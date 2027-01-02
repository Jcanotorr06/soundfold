import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import type * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";

import { type DownloaderService, DownloadFailure, type DownloadWork } from "./downloader.ts";
import type { DownloadRoom, MissingRoom } from "./download-room.ts";
import {
  Download,
  downloadFor,
  type DownloadItem,
  type FileToKeep,
  filesOf,
  isAutomatic,
  isOfSource,
  isSpokenDownload,
  isSpokenFile,
  keepingList,
  nameOf,
} from "./download-files.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import { logOperation, logProblem } from "./observability.ts";
import type { PlaybackFile } from "./player.ts";
import { isPublishedSince } from "./published-since.ts";
import {
  accountChangesOf,
  accountOf,
  isSameAccount,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import { type Episode, SourceFailure } from "./sources.ts";
import {
  LOST_DOWNLOADS,
  noStorage,
  type SourceKind,
  Storage,
  StorageFailure,
  type StorageChange,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const SavedFormat = Schema.fromJsonString(
  Schema.Struct({
    contentType: Schema.optionalKey(Schema.String),
    codec: Schema.optionalKey(Schema.String),
    /** How large it is, at least. What waits for room then needn't be asked for again to know. */
    bytes: Schema.optionalKey(Schema.Finite),
    /** Of a Book's file, because the library's Book can change afterwards. */
    durationSeconds: Schema.optionalKey(Schema.Finite),
  }),
);
const Saved = Schema.fromJsonString(Schema.Struct({ downloads: Schema.Array(Download) }));

/** A Show whose new Episodes are Downloaded by themselves. */
const AutomaticShow = Schema.Struct({
  /** When that was turned on. What was published before is left alone. */
  since: Schema.Finite,
  /** The IDs of its Episodes that were Downloaded and removed since, which don't come back by themselves. */
  removed: Schema.Array(Schema.String),
});
type AutomaticShow = typeof AutomaticShow.Type;
const SavedAutomaticShow = Schema.fromJsonString(AutomaticShow);

/** A file that is on the device. */
type FileHere = Pick<PlaybackFile, "url" | "contentType" | "codec"> & {
  readonly durationSeconds?: number;
};

const FailureReason = Schema.Literals(["missing", "unavailable"]);

/** A file that at least one Download needs. Whether it is on the device, only the files say. */
interface Entry {
  readonly file: FileToKeep;
  /** Where the file is. Missing until all of it has arrived. */
  url?: Redacted.Redacted;
  /** How many hundredths of it have arrived, as far as this run of the app knows. */
  percent: number;
  /** How often it failed while the server answered. */
  attempts: number;
  /** How large it is. At least, if the server doesn't say. Missing until something is known. */
  bytes: number | undefined;
  /** How much of it is on the device, while it isn't whole. */
  keptBytes: number;
  /** Why it isn't tried until the listener asks for it. This is also saved, and outlasts the app. */
  failure: typeof FailureReason.Type | undefined;
}

/** What is kept for one account. */
interface Kept {
  readonly owner: SourceDetails;
  readonly downloads: ReadonlyMap<string, Download>;
  readonly entries: Map<string, Entry>;
  /** By the ID of the Show. Those that aren't in it are off. */
  readonly automatic: ReadonlyMap<string, AutomaticShow>;
}

type AnEpisode = Pick<Episode, "id" | "showId" | "publishedAt">;

/**
 * docs/failures-and-diagnostics.md#a-download-stalls
 *
 * @public
 */
export type DownloadState = "waiting" | "under-way" | "retrying" | "failed" | "downloaded";

interface DownloadsState {
  /** Every file that a Download needs, by its key. */
  readonly files: ReadonlyMap<string, DownloadState>;
}

/** @public */
export interface DownloadProgress {
  readonly finished: number;
  readonly total: number;
  /** Of a Book or an Episode, because its files are few and large. */
  readonly percent?: number;
  /** The one of the whole Download. It has failed once nothing is left that could still arrive. */
  readonly state: DownloadState;
  /** What it waits for, if that isn't only its turn. "wifi" stands for any network that isn't metered. */
  readonly waitsFor?: "source" | "sign-in" | "network" | "wifi" | "room";
  /** With "room". */
  readonly missing?: MissingRoom;
  /** It has failed because the server no longer has the files. */
  readonly isGone?: boolean;
  /** Soundfold Downloaded it by itself. */
  readonly isAutomatic?: true;
}

const ASKED = { area: "settings", key: "downloads/asked" } as const;
/** How the keys of each Source's records begin. */
const records = { music: "downloads", "books-and-shows": "spoken-downloads" } as const;

/**
 * The format of a file, why a file failed, a Download whose notice the listener dismissed, or a Show whose
 * new Episodes are Downloaded by themselves.
 */
const Part = Schema.Literals(["file", "failed", "dismissed", "automatic"]);
type Part = typeof Part.Type;
/** Whose it is, then the part, then the file, the Download or the Show. */
const PartKey = Schema.fromJsonString(
  Schema.Tuple([Schema.String, Schema.String, Schema.String, Part, Schema.String]),
);

/** What is heard by itself, unlike an album or a playlist. */
export type HeardKind = FileToKeep["item"]["kind"];

const MOST_ATTEMPTS = 5;
const LONGEST_WAIT = 300_000;
/** How often to look whether the device has room again. Android tells only Kotlin. */
const ROOM_WAIT = 60_000;

const newEntry = (file: FileToKeep): Entry => ({
  file,
  percent: 0,
  attempts: 0,
  bytes: undefined,
  keptBytes: 0,
  failure: undefined,
});

const isPending = ({ url, failure }: Entry) => !url && !failure;
/** How much of a file is still to come, as far as that is known. */
const bytesToCome = ({ bytes = 0, keptBytes }: Entry) => Math.max(0, bytes - keptBytes);

const noRoom = () => new DownloadFailure({ reason: "space" });

/** The Source is the problem, and not a file. The diagnostics record has an entry for that already. */
class SourceAway extends Data.TaggedError("SourceAway")<{
  readonly waitsFor: "source" | "sign-in" | "network";
}> {}
const awayFor = ({ reason }: SourceFailure) =>
  new SourceAway({
    waitsFor:
      reason === "sign-in-required" ? "sign-in" : reason === "offline" ? "network" : "source",
  });
const isAboutFile = ({ reason }: SourceFailure) =>
  ["missing", "refused", "invalid-reply"].includes(reason);

export type WorkOfSource = Pick<DownloadWork, "finished" | "total">;

export interface DownloadsDevice {
  readonly tell?: (notice: Notice) => Effect.Effect<void>;
  readonly clearNotice?: (cause: NoticeCause) => Effect.Effect<void>;
  /** What the library calls it, for a notice. */
  readonly titleOf?: (item: DownloadItem) => string | undefined;
  /** Runs once, at the first Download on this device. The Download doesn't wait for it. */
  readonly askPermission?: Effect.Effect<void>;
}

/** Downloads also play while the account has to sign in again. */
const remembered = (status: SourceStatus): SourceStatus => ({
  ...status,
  source: accountOf(status),
});

/**
 * Keeps what the listener Downloaded from one Source on the device, and moves its files one at a time.
 * docs/downloads.md
 *
 * A Download is saved before its file is asked for, and forgotten before its file is removed. So a file
 * without a saved Download is left over from an app that was killed, and goes at the next start.
 */
export const startSourceDownloads = Effect.fnUntraced(function* (
  kind: SourceKind,
  /** Looks up where the server has a file, just before it is moved. */
  resolve: (file: FileToKeep) => Effect.Effect<PlaybackFile, SourceFailure>,
  findSourceProblem: Effect.Effect<SourceFailure | undefined>,
  downloader: Omit<DownloaderService, "keepRunning"> & {
    /** With as many finished as there are, this Source has nothing left. */
    readonly keepRunning: (kind: SourceKind, work: WorkOfSource) => Effect.Effect<void>;
    /** Held while a file is moved, because the Sources move theirs one after the other. */
    readonly turn: Semaphore.Semaphore;
    readonly room: DownloadRoom;
    /** The listener's choice of network. */
    readonly cellular: {
      readonly isAllowed: () => boolean;
      readonly subscribe: (changed: () => void) => () => void;
    };
    /** Hears what this Source waits for room for, if for anything, so that one notice can say so. */
    readonly tellRoom: (kind: SourceKind, missing: MissingRoom | undefined) => Effect.Effect<void>;
  },
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  device: DownloadsDevice & { readonly storage: StorageService },
) {
  const scope = yield* Effect.scope;
  const LOST = LOST_DOWNLOADS[kind];
  const keyFor = ({ address, username }: SourceDetails) =>
    ({
      area: "downloads",
      key: JSON.stringify([records[kind], address, username]),
    }) as const;
  /**
   * What goes with one file or one Download is on its own, because the list of a long playlist would
   * otherwise be saved again for each of its Tracks.
   */
  const partKeyFor = ({ address, username }: SourceDetails, part: Part, name: string) =>
    ({
      area: "downloads",
      key: JSON.stringify([records[kind], address, username, part, name]),
    }) as const;
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const store = createStore<DownloadsState>(() => ({ files: new Map() }));
  /** Held while what is saved and the files have to stay in step. */
  const editing = yield* Semaphore.make(1);
  const wake = yield* Queue.sliding<void>(1);
  const wakeUp = Effect.asVoid(Queue.offer(wake, undefined));
  const moving =
    yield* FiberHandle.make<
      Result.Result<void, SourceAway | SourceFailure | DownloadFailure | StorageFailure>
    >();
  /** Done once what was saved for the first account is known, or that there is none. */
  const opened = yield* Deferred.make<void>();
  let open: Kept | undefined;
  const { room, cellular } = downloader;
  let movingKey: string | undefined;
  /** Ends the transfer under way, once its file turns out not to fit. */
  let outOfRoom: Deferred.Deferred<never, DownloadFailure> | undefined;
  /** How large the unfinished files are together, as far as that is known. */
  let knownBytes = 0;
  /** Until then, it isn't known what waits. */
  let isMeasured = false;
  /** How many files waited for room when that was last looked at. */
  let withoutRoom = 0;
  let hasArrived = false;
  /** An earlier run of the app can have asked for it too. */
  let isKeptRunning = true;
  let finished = 0;
  /** How long to leave a Source that is away. */
  let sourceWait = 1000;
  /** Why the last attempt said nothing about its file. */
  let stalledBy: SourceAway["waitsFor"] | undefined;
  /** The Downloads whose failure has its notice now, and those whose notice was dismissed, by name. */
  const noticed = new Set<string>();
  const dismissed = new Set<string>();

  const waitsFor = () => (connection.getState().source ? stalledBy : "sign-in");
  /** What has to be freed before the rest of these fits. They need a byte, even if no size is known. */
  const missingFor = (...entries: ReadonlyArray<Entry>) =>
    room.missingFor(
      Math.max(
        1,
        entries.reduce((sum, entry) => sum + bytesToCome(entry), 0),
      ),
    );
  /** Mostly there is room for all, and then nothing has to look at each of them. */
  const hasRoomForAll = () => room.missingFor(Math.max(1, knownBytes)) === undefined;
  const setBytes = (entry: Entry, bytes: number | undefined) => {
    knownBytes += (bytes ?? 0) - (entry.bytes ?? 0);
    entry.bytes = bytes;
  };
  const stateOf = (entry: Entry): DownloadState => {
    const { url, file, failure, attempts } = entry;
    if (url) return "downloaded";
    if (file.key === movingKey && hasArrived) return "under-way";
    if (failure) return "failed";
    return attempts > 0 && !waitsFor() && !missingFor(entry) ? "retrying" : "waiting";
  };
  /** What is whole on the device. Each list is the same one until something joins or leaves it. */
  const here: Record<HeardKind, ReadonlySet<string>> = {
    track: new Set(),
    book: new Set(),
    episode: new Set(),
  };
  /** False once a file has arrived, or which files are needed has changed. */
  let isHereKnown = true;
  function findHere() {
    if (isHereKnown) return here;
    isHereKnown = true;
    const now = { track: new Set<string>(), book: new Set<string>(), episode: new Set<string>() };
    const entries = Array.from(open?.entries.values() ?? []);
    for (const { url, file } of entries) if (url) now[file.item.kind].add(file.item.id);
    // A Book of which one file is missing.
    for (const { url, file } of entries) if (!url) now[file.item.kind].delete(file.item.id);
    for (const one of ["track", "book", "episode"] as const) {
      const [before, after] = [here[one], now[one]];
      if (before.size !== after.size || after.values().some((id) => !before.has(id)))
        here[one] = after;
    }
    return here;
  }
  /** What `progress` counted since the last change. */
  const counted = new Map<string, DownloadProgress>();
  const publish = () => {
    counted.clear();
    store.setState({
      files: new Map(Array.from(open?.entries ?? [], ([key, entry]) => [key, stateOf(entry)])),
    });
  };

  const entriesOf = (download: Download) =>
    filesOf(download).flatMap(({ key }) => open?.entries.get(key) ?? []);
  /** What has to be freed for a whole Download. */
  const missingOf = (entries: ReadonlyArray<Entry>) => {
    const own = entries.filter(isPending);
    return own.length > 0 ? missingFor(...own) : undefined;
  };
  /** Where a Download stands as a whole. */
  const wholeState = (
    entries: ReadonlyArray<Entry>,
  ): Pick<DownloadProgress, "state" | "waitsFor" | "missing" | "isGone"> => {
    const unfinished = entries.filter(({ url }) => !url);
    const states = unfinished.map(stateOf);
    if (states.length === 0) return { state: "downloaded" };
    if (states.includes("under-way")) return { state: "under-way" };
    if (states.every((state) => state === "failed"))
      return { state: "failed", isGone: unfinished.every(({ failure }) => failure === "missing") };
    const cause = waitsFor();
    const missing = cause === "sign-in" ? undefined : missingOf(entries);
    if (missing) return { state: "waiting", waitsFor: "room", missing };
    if (states.includes("retrying")) return { state: "retrying" };
    if (cause === undefined) return { state: "waiting" };
    const isForWifi = cause === "network" && !cellular.isAllowed();
    return { state: "waiting", waitsFor: isForWifi ? "wifi" : cause };
  };

  const withoutNotice = (name: string) => device.clearNotice?.(`download:${name}`) ?? Effect.void;
  const setDismissed = (owner: SourceDetails, names: ReadonlyArray<string>, isDismissed: boolean) =>
    storage
      .write(
        names.map((name) => ({
          ...partKeyFor(owner, "dismissed", name),
          value: isDismissed ? "true" : undefined,
        })),
      )
      .pipe(Effect.catch((error) => logProblem("download.save-failure", { error })));

  /**
   * Gives each Download that has failed its notice, and takes those away of which that is no longer so. Files
   * that several of them need are one cause, which one notice is enough for. An automatic one has none.
   */
  const updateNotices = Effect.suspend(() => {
    if (!open) return Effect.void;
    const { owner, downloads, entries } = open;
    const isAnyFailed = entries.values().some(({ failure }) => failure);
    if (!isAnyFailed && noticed.size === 0 && dismissed.size === 0) return Effect.void;
    const failed = new Map(
      Array.from(downloads).flatMap(([name, download]) => {
        if (isAutomatic(download)) return [];
        const own = entriesOf(download);
        const { state, isGone = false } = wholeState(own);
        if (state !== "failed") return [];
        const keys = own.flatMap(({ url, file }) => (url ? [] : [file.key]));
        return [[name, { download, isGone, keys }] as const];
      }),
    );
    const over = [...noticed, ...dismissed].filter((name) => !failed.has(name));
    const noLongerDismissed = over.filter((name) => dismissed.has(name));
    for (const name of over) {
      noticed.delete(name);
      dismissed.delete(name);
    }
    const sharing = (keys: ReadonlyArray<string>) => {
      const shared = new Set(keys);
      return Array.from(failed).flatMap(([name, other]) =>
        other.keys.some((key) => shared.has(key)) ? [name] : [],
      );
    };
    const notices: Array<Notice> = [];
    for (const [name, { download, isGone, keys }] of failed) {
      if (dismissed.has(name) || sharing(keys).some((other) => noticed.has(other))) continue;
      noticed.add(name);
      notices.push({
        type: "download-failed",
        cause: `download:${name}`,
        title: device.titleOf?.(download),
        isGone,
        action: tryAgain(download),
        onDismiss: Effect.suspend(() => {
          const names = sharing(keys);
          for (const one of names) dismissed.add(one);
          noticed.delete(name);
          return setDismissed(owner, names, true);
        }),
      });
    }
    return Effect.forEach(over, withoutNotice, { discard: true }).pipe(
      Effect.andThen(
        noLongerDismissed.length > 0 ? setDismissed(owner, noLongerDismissed, false) : Effect.void,
      ),
      Effect.andThen(
        Effect.forEach(notices, (notice) => device.tell?.(notice) ?? Effect.void, {
          discard: true,
        }),
      ),
    );
  });

  const save = (
    owner: SourceDetails,
    downloads: ReadonlyMap<string, Download>,
    ...others: ReadonlyArray<StorageChange>
  ) =>
    storage.write([
      { ...keyFor(owner), value: JSON.stringify({ downloads: Array.from(downloads.values()) }) },
      { ...LOST, value: undefined },
      ...others,
    ]);
  const readFormat = (owner: SourceDetails, key: string) =>
    Effect.map(storage.read(partKeyFor(owner, "file", key)), (stored) =>
      Option.getOrElse(
        Schema.decodeUnknownOption(SavedFormat)(stored),
        (): typeof SavedFormat.Type => ({}),
      ),
    );

  /** Learned from an attempt that ran out of room. */
  const saveBytes = (owner: SourceDetails, { file: { key }, bytes }: Entry) =>
    editing
      .withPermit(
        Effect.gen(function* () {
          if (bytes === undefined || !open?.entries.has(key)) return;
          const value = JSON.stringify({ ...(yield* readFormat(owner, key)), bytes });
          yield* storage.write([{ ...partKeyFor(owner, "file", key), value }]);
        }),
      )
      .pipe(Effect.catch((error) => logProblem("download.save-failure", { error })));
  const measureKept = (entry: Entry) =>
    Effect.map(
      Effect.orElseSucceed(downloader.bytesOf(entry.file.key), () => entry.keptBytes),
      (bytes) => {
        entry.keptBytes = bytes;
      },
    );

  /** These are no longer on the device, so they are moved again. */
  const lose = (entries: ReadonlyArray<Entry>) =>
    Effect.suspend(() => {
      const lost = entries.filter(
        (entry) => entry.url && open?.entries.get(entry.file.key) === entry,
      );
      if (lost.length === 0) return Effect.void;
      for (const entry of lost) {
        delete entry.url;
        entry.percent = 0;
        entry.keptBytes = 0;
      }
      isHereKnown = false;
      publish();
      return Effect.andThen(room.measure, wakeUp);
    });

  const removeFile = (key: string) =>
    downloader.remove(key).pipe(Effect.catch((error) => logProblem("download.remove", { error })));

  /** Its format goes first, because a file that is left over is found again. */
  const forget = (owner: SourceDetails, key: string) =>
    Effect.andThen(
      storage
        .write([
          { ...partKeyFor(owner, "file", key), value: undefined },
          { ...partKeyFor(owner, "failed", key), value: undefined },
        ])
        .pipe(Effect.catch((error) => logProblem("download.remove", { error }))),
      removeFile(key),
    );

  const findFiles = Effect.map(
    downloader.files,
    (files) =>
      new Map(
        files.flatMap(({ key, url }) => (isOfSource[kind](key) ? [[key, url] as const] : [])),
      ),
  );

  /** Removes the files that no Download needs. Another change can come between two of them. */
  const clean = (owner: SourceDetails, keys: ReadonlyArray<string>) =>
    Effect.forEach(
      keys,
      (key) =>
        editing.withPermit(
          Effect.suspend(() =>
            // It may have been Downloaded again, or belong to another account by now.
            open?.owner === owner && !open.entries.has(key) ? forget(owner, key) : Effect.void,
          ),
        ),
      { discard: true },
    ).pipe(Effect.andThen(keys.length > 0 ? room.measure : Effect.void));

  /** Reads what was saved, and finds the files that nothing there asks for. */
  const read = Effect.fnUntraced(function* (owner: SourceDetails) {
    const files = yield* findFiles;
    const stored = yield* storage.read(keyFor(owner));
    const decoded = Schema.decodeUnknownOption(Saved)(stored);
    const isDamaged =
      Option.isNone(decoded) && (stored !== undefined || (yield* storage.read(LOST)) !== undefined);
    let saved = Option.isSome(decoded) ? decoded.value.downloads : [];
    if (isDamaged) {
      yield* logProblem("downloads.read", { error: new StorageFailure({ reason: "damaged" }) });
      // The whole files say what was Downloaded.
      saved = Array.from(files).flatMap(([key, url]) => (url && downloadFor(key)) || []);
    }
    const downloads = new Map(saved.map((download) => [nameOf(download), download]));
    if (isDamaged) yield* save(owner, downloads);
    const entries = new Map<string, Entry>();
    for (const file of Array.from(downloads.values()).flatMap(filesOf)) {
      const url = files.get(file.key);
      entries.set(file.key, { ...newEntry(file), ...(url && { url }) });
    }
    const automatic = new Map<string, AutomaticShow>();
    for (const key of yield* storage.keys("downloads")) {
      const parsed = Option.getOrUndefined(Schema.decodeOption(PartKey)(key));
      if (!parsed) continue;
      const [record, address, username, part, name] = parsed;
      const isOwn = record === records[kind] && isSameAccount({ address, username }, owner);
      if (!isOwn) continue;
      if (part === "file") {
        const unfinished = entries.get(name);
        if (!unfinished || unfinished.url) continue;
        setBytes(unfinished, (yield* readFormat(owner, name)).bytes);
        yield* measureKept(unfinished);
        continue;
      }
      if (part === "automatic") {
        const show = Schema.decodeUnknownOption(SavedAutomaticShow)(
          yield* storage.read({ area: "downloads", key }),
        );
        // It is off then, and nothing that is there is lost.
        if (Option.isNone(show))
          yield* logProblem("downloads.read", { error: new StorageFailure({ reason: "damaged" }) });
        else automatic.set(name, show.value);
        continue;
      }
      const entry = part === "failed" ? entries.get(name) : undefined;
      if (part === "dismissed" && downloads.has(name)) dismissed.add(name);
      else if (entry && !entry.url)
        entry.failure = Option.getOrUndefined(
          Schema.decodeUnknownOption(FailureReason)(
            yield* storage.read({ area: "downloads", key }),
          ),
        );
      // It belongs to a Download that was removed while the app was killed.
      else yield* storage.write([{ area: "downloads", key, value: undefined }]);
    }
    const leftOver = Array.from(files.keys()).filter((key) => !entries.has(key));
    return { now: { owner, downloads, entries, automatic }, leftOver };
  });

  /** Something else can remove a file while the app runs. If the device can't say, nothing is lost. */
  const findLost = Effect.gen(function* () {
    // Only those from before, because one can arrive while the device lists its files.
    const whole = Array.from(open?.entries.values() ?? []).filter(({ url }) => url);
    if (whole.length === 0) return;
    const files = yield* findFiles;
    yield* lose(whole.filter(({ file }) => !files.get(file.key)));
  }).pipe(
    Effect.catch((error) => logProblem("downloads.read", { error })),
    Effect.annotateLogs({ source: kind }),
  );

  /** Removes all files of this Source, unless one of its accounts still has Downloads. */
  const tidy = Effect.gen(function* () {
    const begins = `["${records[kind]}",`;
    if ((yield* storage.keys("downloads")).some((key) => key.startsWith(begins))) return;
    for (const key of (yield* findFiles).keys()) yield* removeFile(key);
    yield* room.measure;
  });

  const stopRunning = Effect.suspend(() => {
    const done = { finished, total: finished };
    finished = 0;
    if (!isKeptRunning) return Effect.void;
    isKeptRunning = false;
    return downloader.keepRunning(kind, done);
  });
  const pending = () => Array.from(open?.entries.values() ?? []).filter(isPending);
  /** Without those of a Download that has to wait for room as a whole. */
  const movable = () => {
    const all = pending();
    if (!open || hasRoomForAll()) return all;
    const fitting = new Set(
      Array.from(open.downloads.values()).flatMap((download) => {
        const entries = entriesOf(download);
        return missingOf(entries) ? [] : entries;
      }),
    );
    return all.filter((entry) => fitting.has(entry));
  };
  const countWithoutRoom = (fitting?: ReadonlyArray<Entry>) =>
    hasRoomForAll() ? 0 : pending().length - (fitting ?? movable()).length;
  const keepRunning = Effect.suspend(() => {
    isKeptRunning = true;
    const left = movable();
    // The rest of its Download can have run out of room since it began.
    const isMovingToo = movingKey !== undefined && left.every(({ file }) => file.key !== movingKey);
    const total = finished + left.length + (isMovingToo ? 1 : 0);
    return downloader.keepRunning(kind, { finished, total });
  });
  /** Says so also during a transfer, which can take hours. */
  const roomChanges = yield* Queue.sliding<void>(1);
  const tellRoom = Effect.suspend(() => {
    if (!isMeasured) return Effect.void;
    const downloads = hasRoomForAll() ? [] : Array.from(open?.downloads.values() ?? []);
    const missing = downloads
      .values()
      .map((one) => (isAutomatic(one) ? undefined : missingOf(entriesOf(one))));
    return downloader.tellRoom(
      kind,
      missing.find((one) => one !== undefined),
    );
  });
  yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(roomChanges), tellRoom)));

  /** One item can also fail while the Source answers, and mustn't hold up the others. */
  const blame = <Failure>(error: Failure) =>
    Effect.flatMap(findSourceProblem, (problem) => Effect.fail(problem ? awayFor(problem) : error));

  /** Moves a file for as long as there is room for it. */
  const transfer = Effect.fnUntraced(function* (
    owner: SourceDetails,
    entry: Entry,
    found: PlaybackFile,
  ) {
    const { key } = entry.file;
    yield* room.measure;
    yield* measureKept(entry);
    const before = room.state.getState();
    setBytes(entry, found.bytes ?? entry.bytes);
    if (missingFor(entry)) return yield* noRoom();
    /** A file whose size the server didn't say can have gone over the limit. Gives whether it had. */
    const removeIfOver = Effect.gen(function* () {
      yield* room.measure;
      yield* measureKept(entry);
      const { usedBytes, limitBytes } = room.state.getState();
      // Lowering the limit removes nothing.
      if (usedBytes <= limitBytes || limitBytes < before.limitBytes) return false;
      setBytes(entry, Math.max(entry.bytes ?? 0, entry.keptBytes));
      yield* removeFile(key);
      entry.keptBytes = 0;
      yield* room.measure;
      return true;
    });
    const full = yield* Deferred.make<never, DownloadFailure>();
    outOfRoom = full;
    return yield* Effect.raceFirst(downloader.transfer(key, found), Deferred.await(full)).pipe(
      Effect.ensuring(Effect.sync(() => (outOfRoom = undefined))),
      // It can arrive whole before anything says how much there is.
      Effect.tap(() => Effect.flatMap(removeIfOver, (isOver) => (isOver ? noRoom() : Effect.void))),
      Effect.tapError(({ reason }) =>
        Effect.gen(function* () {
          yield* removeIfOver;
          if (reason !== "space") return;
          const { leftBytes } = room.state.getState();
          // The device refused it before its size was known.
          const wasStopped = yield* Deferred.isDone(full);
          if (!wasStopped && !missingFor(entry) && leftBytes < Infinity)
            setBytes(entry, entry.keptBytes + leftBytes + 1);
          yield* saveBytes(owner, entry);
        }),
      ),
    );
  });

  /** One attempt at one file. */
  const move = Effect.fnUntraced(function* (owner: SourceDetails, entry: Entry) {
    const { key } = entry.file;
    // Also before asking the server, which may be out of reach from any other network.
    if (!(yield* downloader.hasAllowedNetwork))
      return yield* new DownloadFailure({ reason: "no-allowed-network" });
    const found = yield* resolve(entry.file).pipe(
      Effect.catchIf((error) => !isAboutFile(error), blame),
    );
    const { contentType, codec, durationSeconds } = found;
    yield* editing.withPermit(
      Effect.gen(function* () {
        // It was removed just before this began.
        if (open?.entries.get(key) !== entry) return yield* Effect.interrupt;
        const before = yield* readFormat(owner, key);
        const isSame = before.contentType === contentType && before.codec === codec;
        const length = isSpokenFile(entry.file) ? { durationSeconds } : {};
        // What an earlier attempt found out, if the server doesn't say.
        const bytes = found.bytes ?? (isSame ? before.bytes : undefined);
        const isSameLength = before.durationSeconds === length.durationSeconds;
        if (isSame && isSameLength && before.bytes === bytes) return;
        // What arrived of another kind of file can't be carried on.
        if (!isSame && before.contentType !== undefined) yield* removeFile(key);
        const format = {
          ...(contentType !== undefined && { contentType }),
          ...(codec !== undefined && { codec }),
          ...(bytes !== undefined && { bytes }),
          ...length,
        };
        yield* storage.write([
          { ...partKeyFor(owner, "file", key), value: JSON.stringify(format) },
        ]);
      }),
    );
    entry.url = yield* transfer(owner, entry, found).pipe(
      Effect.catchIf(
        // The Source has nothing to do with the others.
        ({ reason }) => reason !== "no-allowed-network" && reason !== "space",
        blame,
      ),
    );
    setBytes(entry, undefined);
    isHereKnown = false;
    finished += 1;
  });

  /** Leaves a file until the listener asks for it again. */
  const giveUp = (owner: SourceDetails, entry: Entry, reason: NonNullable<Entry["failure"]>) =>
    editing.withPermit(
      Effect.suspend(() => {
        const { key } = entry.file;
        // It was removed meanwhile.
        if (open?.entries.get(key) !== entry) return Effect.void;
        entry.failure = reason;
        publish();
        return storage
          .write([{ ...partKeyFor(owner, "failed", key), value: reason }])
          .pipe(Effect.catch((error) => logProblem("download.save-failure", { error })));
      }),
    );

  /** Tries the next file, and gives how long to wait after that. */
  const moveNext = Effect.fnUntraced(function* (owner: SourceDetails, entry: Entry) {
    yield* keepRunning;
    movingKey = entry.file.key;
    hasArrived = false;
    const exit = yield* FiberHandle.run(
      moving,
      Effect.result(downloader.turn.withPermit(move(owner, entry))),
    ).pipe(
      Effect.flatMap(Fiber.await),
      Effect.onInterrupt(() => FiberHandle.clear(moving)),
      Effect.ensuring(
        Effect.sync(() => {
          movingKey = undefined;
        }),
      ),
    );
    if (Exit.isFailure(exit)) {
      publish();
      // It was removed meanwhile.
      if (Cause.hasInterruptsOnly(exit.cause)) return 0;
      return yield* Effect.failCause(exit.cause);
    }
    if (Result.isFailure(exit.value)) {
      const wait = yield* afterFailure(owner, entry, exit.value.failure);
      publish();
      yield* updateNotices;
      return wait;
    }
    stalledBy = undefined;
    sourceWait = 1000;
    publish();
    // The others of its Download can have failed before.
    yield* updateNotices;
    return 0;
  });

  /** Gives how long to wait after an attempt that failed. */
  const afterFailure = Effect.fnUntraced(function* (
    owner: SourceDetails,
    entry: Entry,
    error: SourceAway | SourceFailure | DownloadFailure | StorageFailure,
  ) {
    if (error instanceof SourceAway) {
      stalledBy = error.waitsFor;
      const wait = sourceWait;
      sourceWait = Math.min(wait * 2, LONGEST_WAIT);
      return wait;
    }
    if (error.reason === "no-allowed-network") {
      // Not a fault: the listener's choice of network forbids it. A "running" event ends the wait.
      stalledBy = "network";
      return Infinity;
    }
    stalledBy = undefined;
    sourceWait = 1000;
    const { item } = entry.file;
    if (error.reason === "space") {
      const missing = missingFor(entry);
      // Otherwise the notice is noted, or the listener's own limit is reached.
      if (!missing) yield* logProblem("download.transfer", { error, item });
      return missing ? 0 : ROOM_WAIT;
    }
    entry.attempts += 1;
    const isGone = error.reason === "missing";
    if (isGone || entry.attempts >= MOST_ATTEMPTS) {
      yield* logProblem("download.failed", { error, item });
      yield* giveUp(owner, entry, isGone ? "missing" : "unavailable");
      return 0;
    }
    yield* logProblem("download.retry", { error, item });
    return 1000 * 2 ** (entry.attempts - 1);
  });

  /** Goes on for as long as the account is there. */
  const moveAll = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* room.measure;
    isMeasured = true;
    while (true) {
      const isSignedIn = connection.getState().source !== undefined;
      const waiting = isSignedIn ? movable() : [];
      withoutRoom = isSignedIn ? countWithoutRoom(waiting) : 0;
      Queue.offerUnsafe(roomChanges, undefined);
      // One that failed lets the others go first.
      const fewest = waiting.reduce((least, { attempts }) => Math.min(least, attempts), Infinity);
      const next = waiting.find(({ attempts }) => attempts === fewest);
      if (!next) {
        yield* stopRunning;
        // Nothing says when something else makes room on the device.
        if (withoutRoom > 0)
          yield* Effect.timeoutOrElse(Queue.take(wake), {
            duration: ROOM_WAIT,
            orElse: () => room.measure,
          });
        else yield* Queue.take(wake);
        continue;
      }
      const wait = yield* moveNext(owner, next);
      if (wait > 0)
        yield* Effect.raceFirst(
          Queue.take(wake),
          wait === Infinity ? Effect.never : Effect.sleep(wait),
        );
    }
  });

  const follow = Effect.fnUntraced(function* (owner: SourceDetails | undefined) {
    open = undefined;
    isHereKnown = false;
    stalledBy = undefined;
    isMeasured = false;
    knownBytes = 0;
    publish();
    yield* Effect.forEach([...noticed, ...dismissed], withoutNotice, { discard: true });
    noticed.clear();
    dismissed.clear();
    const opening = yield* editing
      .withPermit(owner ? read(owner) : Effect.as(tidy, undefined))
      .pipe(
        // Nothing is removed while it isn't known what belongs here.
        Effect.catch((error) => Effect.as(logProblem("downloads.read", { error }), undefined)),
        // Playback waits for this, also of what isn't Downloaded.
        Effect.catchDefect((error) =>
          Effect.as(logProblem("downloads.read", { error }), undefined),
        ),
      );
    open = opening?.now;
    isHereKnown = false;
    publish();
    yield* Deferred.succeed(opened, undefined);
    // Those that an earlier run of the app gave stay until they are dismissed.
    yield* updateNotices;
    if (!owner || !opening)
      return yield* Effect.andThen(downloader.tellRoom(kind, undefined), stopRunning);
    // Playback doesn't wait for this, because a long playlist can leave thousands of files.
    return yield* Effect.all([clean(owner, opening.leftOver), moveAll(owner)], {
      concurrency: "unbounded",
      discard: true,
    });
  });

  yield* accountChangesOf({
    getState: () => remembered(connection.getState()),
    subscribe: (changed) =>
      connection.subscribe((now, before) => changed(remembered(now), remembered(before))),
  }).pipe(
    Stream.map((change) => (change === "removed" ? undefined : change)),
    Stream.changesWith((one, other) => (one && other ? isSameAccount(one, other) : one === other)),
    Stream.switchMap((owner) => Stream.fromEffectDrain(follow(owner))),
    Stream.runDrain,
    Effect.annotateLogs({ source: kind }),
    Effect.forkScoped,
  );

  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const stopRoom = room.state.subscribe(() => {
        const entry = movingKey === undefined ? undefined : open?.entries.get(movingKey);
        if (entry && outOfRoom) {
          // Once all of it has arrived, it needs nothing more.
          if (room.missingFor(bytesToCome(entry)))
            Deferred.doneUnsafe(outOfRoom, Exit.fail(noRoom()));
        }
        const before = withoutRoom;
        withoutRoom = countWithoutRoom();
        if (before === 0 && withoutRoom === 0) return;
        Queue.offerUnsafe(roomChanges, undefined);
        publish();
        // Otherwise each part that arrives would end the wait before a retry.
        if (withoutRoom !== before) Queue.offerUnsafe(wake, undefined);
      });
      const stopCellular = cellular.subscribe(() => {
        if (stalledBy !== "network") return;
        publish();
        Queue.offerUnsafe(wake, undefined);
      });
      return () => {
        stopRoom();
        stopCellular();
      };
    }),
    (stop) => Effect.sync(stop),
  );
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      connection.subscribe(({ source: now, reachability }, before) => {
        const isBack =
          (now && !before.source) || (before.reachability?.failure && !reachability?.failure);
        if (isBack) {
          stalledBy = undefined;
          sourceWait = 1000;
          for (const entry of open?.entries.values() ?? []) entry.attempts = 0;
          Queue.offerUnsafe(wake, undefined);
        }
        // Without an account, they wait for the sign-in.
        if (isBack || now !== before.source) publish();
      }),
    ),
    (unsubscribe) => Effect.sync(unsubscribe),
  );
  const events = yield* downloader.observe;
  yield* Stream.runForEach(events, (event) =>
    Effect.suspend(() => {
      if (event.type === "running") return wakeUp;
      const entry = movingKey === undefined ? undefined : open?.entries.get(movingKey);
      if (!entry || event.key !== movingKey) return Effect.void;
      const { receivedBytes, totalBytes } = event;
      // Other files can have gone since it began.
      const usedBytes = room.state.getState().usedBytes + receivedBytes - entry.keptBytes;
      entry.keptBytes = receivedBytes;
      setBytes(entry, totalBytes ?? Math.max(entry.bytes ?? 0, receivedBytes));
      const percent =
        totalBytes && isSpokenFile(entry.file)
          ? Math.floor((receivedBytes / totalBytes) * 100)
          : entry.percent;
      if (!hasArrived || percent !== entry.percent) {
        hasArrived = true;
        stalledBy = undefined;
        entry.percent = percent;
        publish();
      }
      return room.arrived(usedBytes);
    }),
  ).pipe(Effect.forkScoped);

  const askOnce = Effect.gen(function* () {
    if ((yield* storage.read(ASKED)) !== undefined) return;
    yield* storage.write([{ ...ASKED, value: "true" }]);
    yield* device.askPermission ?? Effect.void;
  });

  /**
   * Runs a change to what is kept. If it can't be saved, a notice says so, and this gives false. The
   * notice is left out for what the listener didn't ask for.
   */
  const change = (
    name: string,
    work: (now: Kept) => Effect.Effect<void, StorageFailure>,
    isAsked = true,
  ) =>
    logOperation(
      `command.downloads.${name}`,
      Effect.andThen(
        Deferred.await(opened),
        editing.withPermit(
          Effect.suspend(() =>
            open ? work(open) : Effect.fail(new StorageFailure({ reason: "unavailable" })),
          ),
        ),
      ).pipe(
        Effect.tap(() => updateNotices),
        Effect.tap(() => Queue.offer(roomChanges, undefined)),
        Effect.tap(() => (isAsked && device.clearNotice?.("download-unsaved")) || Effect.void),
        Effect.as(true),
        Effect.catch(() =>
          Effect.as((isAsked && device.tell?.({ type: "download-unsaved" })) || Effect.void, false),
        ),
        Effect.uninterruptible,
      ),
    ).pipe(Effect.annotateLogs({ source: kind }));

  /** Forgets that these files failed. */
  const revive = Effect.fnUntraced(function* (owner: SourceDetails, entries: ReadonlyArray<Entry>) {
    const failed = entries.filter(({ failure }) => failure);
    if (failed.length === 0) return;
    yield* storage.write(
      failed.map(({ file }) => ({ ...partKeyFor(owner, "failed", file.key), value: undefined })),
    );
    for (const entry of failed) {
      entry.failure = undefined;
      entry.attempts = 0;
    }
  });

  /** Tries again what failed of it. */
  const tryAgain = (item: DownloadItem): Effect.Effect<void> =>
    change(
      "try-again",
      Effect.fnUntraced(function* ({ owner, downloads }) {
        const download = downloads.get(nameOf(item));
        if (!download) return;
        yield* revive(owner, entriesOf(download));
        publish();
        yield* wakeUp;
      }),
    ).pipe(Effect.asVoid);

  /** Whether it is to be Downloaded by itself. */
  const isDue = ({ automatic, downloads }: Kept, episode: AnEpisode, now: number) => {
    const { id, showId } = episode;
    const show = automatic.get(showId);
    return (
      show !== undefined &&
      isPublishedSince(episode, show.since, now) &&
      !show.removed.includes(id) &&
      !downloads.has(nameOf({ kind: "episode", id }))
    );
  };

  /** Turns it on from now on, or off. */
  const setAutomatic = (showId: string, on: boolean) =>
    change(
      "set-automatic",
      Effect.fnUntraced(function* (now) {
        if (now.automatic.has(showId) === on) return;
        const automatic = new Map(now.automatic);
        if (on) automatic.set(showId, { since: yield* Clock.currentTimeMillis, removed: [] });
        else automatic.delete(showId);
        const show = automatic.get(showId);
        yield* storage.write([
          {
            ...partKeyFor(now.owner, "automatic", showId),
            value: show && JSON.stringify(show),
          },
        ]);
        open = { ...now, automatic };
        publish();
        // Nothing may ask for it later, when an Episode arrives by itself.
        if (on) yield* Effect.forkIn(Effect.ignore(askOnce), scope);
      }),
    );

  const add = (
    asked: Download,
    /** Given for what Soundfold adds by itself. It looks once more, because this can have waited. */
    onlyIf?: (now: Kept) => boolean,
  ) =>
    change(
      "add",
      Effect.fnUntraced(function* (now) {
        const { owner, entries } = now;
        const download = { ...asked, addedAt: yield* Clock.currentTimeMillis };
        const name = nameOf(download);
        const files = filesOf(download);
        const known = now.downloads.get(name);
        if ((known && !isAutomatic(known)) || files.length === 0) return;
        if (onlyIf?.(now) === false) return;
        const downloads = new Map(now.downloads).set(name, download);
        yield* save(owner, downloads);
        yield* revive(
          owner,
          files.flatMap(({ key }) => entries.get(key) ?? []),
        );
        for (const file of files) if (!entries.has(file.key)) entries.set(file.key, newEntry(file));
        open = { ...now, downloads };
        isHereKnown = false;
        publish();
        yield* wakeUp;
        if (!onlyIf) yield* Effect.forkIn(Effect.ignore(askOnce), scope);
      }),
      !onlyIf,
    );

  /** Leaves out Downloads, and then the files that none of the others needs. */
  const leaveOut = (
    /** What stays, and what has to be saved with it. Nothing if all of it does. */
    restOf: (now: Kept) =>
      | (Pick<Kept, "downloads"> & {
          readonly automatic?: Kept["automatic"];
          readonly changes?: ReadonlyArray<StorageChange>;
        })
      | undefined,
    isAsked: boolean,
  ) =>
    Effect.suspend(() => {
      let leftOver: { readonly owner: SourceDetails; readonly keys: string[] } | undefined;
      return change(
        "remove",
        Effect.fnUntraced(function* (now) {
          const { owner, entries } = now;
          const rest = restOf(now);
          if (!rest) return;
          const { downloads, automatic = now.automatic, changes = [] } = rest;
          yield* save(owner, downloads, ...changes);
          const needed = new Set(
            Array.from(downloads.values()).flatMap((other) => filesOf(other).map(({ key }) => key)),
          );
          const keys = Array.from(entries.keys()).filter((key) => !needed.has(key));
          for (const key of keys) entries.delete(key);
          open = { ...now, downloads, automatic };
          isHereKnown = false;
          publish();
          leftOver = { owner, keys };
          // It ends before its file goes, so that it can't leave another.
          if (movingKey !== undefined && !needed.has(movingKey)) yield* FiberHandle.clear(moving);
          // Otherwise the phone is kept running until the wait for these is over.
          if (pending().length === 0) yield* wakeUp;
        }),
        isAsked,
      ).pipe(
        Effect.tap(() =>
          Effect.suspend(() => (leftOver ? clean(leftOver.owner, leftOver.keys) : Effect.void)),
        ),
        Effect.uninterruptible,
        Effect.annotateLogs({ source: kind }),
      );
    });

  const remove = (
    item: DownloadItem,
    /** Given for what Soundfold removes by itself. */
    onlyIf?: (download: Download) => boolean,
  ) =>
    leaveOut((now) => {
      const downloads = new Map(now.downloads);
      const removed = downloads.get(nameOf(item));
      if (!removed || onlyIf?.(removed) === false) return undefined;
      downloads.delete(nameOf(item));
      const showId = removed.kind === "episode" ? removed.showId : undefined;
      const show = showId === undefined ? undefined : now.automatic.get(showId);
      if (showId === undefined || !show) return { downloads };
      // In the same write, so that it can't come back after the app was killed.
      const next = { ...show, removed: [...show.removed, removed.id] };
      return {
        downloads,
        automatic: new Map(now.automatic).set(showId, next),
        changes: [{ ...partKeyFor(now.owner, "automatic", showId), value: JSON.stringify(next) }],
      };
    }, !onlyIf);

  /**
   * Replaces each Download with what stays of it. Gives the same one for all of it. The listener didn't
   * ask for this, so only the result says if it can't be saved.
   */
  const keepOnly = (
    owner: SourceDetails,
    /** Asked for again once it is its turn, because the library can have changed since. */
    findStays: () => (download: Download) => ReadonlyArray<Download>,
  ) => {
    const restOf = ({ owner: whose, downloads: before }: Kept) => {
      if (!isSameAccount(whose, owner)) return undefined;
      const downloads = new Map<string, Download>();
      for (const one of Array.from(before.values()).flatMap(findStays()))
        if (!downloads.has(nameOf(one))) downloads.set(nameOf(one), one);
      const isSame =
        downloads.size === before.size &&
        Array.from(downloads).every(([name, one]) => before.get(name) === one);
      return isSame ? undefined : { downloads };
    };
    return Effect.suspend(() =>
      // Mostly all of it stays, and then there is nothing to wait for.
      open && restOf(open) ? leaveOut(restOf, false) : Effect.succeed(true),
    );
  };

  const keepList = keepingList();

  const progressOf = (item: DownloadItem): DownloadProgress | undefined => {
    const name = nameOf(item);
    const known = counted.get(name);
    if (known) return known;
    const download = open?.downloads.get(name);
    if (!download) return undefined;
    const entries = entriesOf(download);
    const total = entries.length;
    const hundredths = entries.reduce((sum, { url, percent }) => sum + (url ? 100 : percent), 0);
    const progress = {
      finished: entries.filter(({ url }) => url).length,
      total,
      ...(isSpokenDownload(item) && { percent: Math.floor(hundredths / total) }),
      ...(isAutomatic(download) && { isAutomatic: true as const }),
      ...wholeState(entries),
    };
    counted.set(name, progress);
    return progress;
  };

  /** Those that aren't all on the device, the oldest first. It is the same list until that changes. */
  const unfinished = () =>
    keepList(
      Array.from(open?.downloads.values() ?? []).filter(
        (download) => progressOf(download)?.state !== "downloaded",
      ),
    );

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** How much of it is on the device. It is the same object until something changes. */
    progress: progressOf,
    unfinished,
    downloadedIds: (wanted: HeardKind) => findHere()[wanted],
    count: () => open?.downloads.size ?? 0,
    tryAgain,
    /** The files that are asked for, or those of a Download, once all of them are on the device. */
    find: Effect.fnUntraced(function* (wanted: DownloadItem | { readonly key: string }) {
      yield* Deferred.await(opened);
      if (!open) return undefined;
      const { owner, downloads, entries } = open;
      const download = "key" in wanted ? undefined : downloads.get(nameOf(wanted));
      const keys =
        "key" in wanted ? [wanted.key] : download ? filesOf(download).map(({ key }) => key) : [];
      const files: Array<FileHere> = [];
      for (const key of keys) {
        const entry = entries.get(key);
        if (!entry?.url) return undefined;
        const { url } = entry;
        // Then it streams. If the device can't say, the file is tried.
        if ((yield* Effect.orElseSucceed(downloader.bytesOf(key), () => undefined)) === 0) {
          yield* lose([entry]);
          return undefined;
        }
        // Most files play without it too.
        const format = yield* Effect.orElseSucceed(readFormat(owner, key), () => ({}));
        files.push({ ...format, url });
      }
      const [first, ...others] = files;
      return first && ([first, ...others] as const);
    }),
    /** One that was there by itself is the listener's from now on. */
    add: (download: Download) => add(download),
    /** A file that another Download needs stays. Gives whether the Download is gone. */
    remove: (item: DownloadItem) => remove(item),
    /** Waits until they were read, or couldn't be. */
    opened: Deferred.await(opened),
    /** Whose they are. Missing until they were read. */
    owner: () => open?.owner,
    all: () => Array.from(open?.downloads.values() ?? []),
    keepOnly,
    /** The Episodes that are Downloaded by themselves, and the Shows that they are from. */
    automatic: {
      /** Whether it is on for any Show. Missing until that is known. */
      isAnyOn: () => {
        if (open) return open.automatic.size > 0;
        return accountOf(connection.getState()) ? undefined : false;
      },
      isOn: (showId: string) => open?.automatic.has(showId) === true,
      set: setAutomatic,
      showIds: () => Array.from(open?.automatic.keys() ?? []),
      /** Also those of Shows where it was turned off since. */
      episodeIds: () =>
        Array.from(open?.downloads.values() ?? []).flatMap((download) =>
          isAutomatic(download) ? [download.id] : [],
        ),
      isDue: (episode: AnEpisode, now: number) => open !== undefined && isDue(open, episode, now),
      /** Leaves it if it is no longer due by now. Gives false only if it can't be saved. */
      add: (episode: AnEpisode, now: number) => {
        const { id, showId } = episode;
        return add({ kind: "episode", id, showId, automatic: true }, (kept) =>
          isDue(kept, episode, now),
        );
      },
      /** Leaves it if the listener has asked for it meanwhile. */
      removeFinished: (id: string) => remove({ kind: "episode", id }, isAutomatic),
    },
    /** The system allows more while the app is open. */
    setForeground: (visible: boolean) =>
      visible
        ? Effect.andThen(
            Effect.andThen(findLost, Effect.andThen(room.measure, wakeUp)),
            Effect.suspend(() => (movingKey === undefined ? Effect.void : keepRunning)),
          )
        : Effect.void,
  };
});
