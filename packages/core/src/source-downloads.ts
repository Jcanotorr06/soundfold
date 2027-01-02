import * as Cause from "effect/Cause";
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

import type { DownloaderService, DownloadFailure, DownloadWork } from "./downloader.ts";
import {
  Download,
  downloadFor,
  type DownloadItem,
  type FileToKeep,
  filesOf,
  isOfSource,
  isSpokenDownload,
  isSpokenFile,
  keepingList,
  nameOf,
} from "./download-files.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import { logOperation, logProblem } from "./observability.ts";
import type { PlaybackFile } from "./player.ts";
import {
  accountChangesOf,
  accountOf,
  isSameAccount,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import { SourceFailure } from "./sources.ts";
import {
  LOST_DOWNLOADS,
  noStorage,
  type SourceKind,
  Storage,
  StorageFailure,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const SavedFormat = Schema.fromJsonString(
  Schema.Struct({
    contentType: Schema.optionalKey(Schema.String),
    codec: Schema.optionalKey(Schema.String),
    /** Of a Book's file, because the library's Book can change afterwards. */
    durationSeconds: Schema.optionalKey(Schema.Finite),
  }),
);
const Saved = Schema.fromJsonString(Schema.Struct({ downloads: Schema.Array(Download) }));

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
  /** It isn't tried until the app or the Source comes back. */
  isSetAside: boolean;
  /** Why it isn't tried until the listener asks for it. This is also saved, and outlasts the app. */
  failure: typeof FailureReason.Type | undefined;
}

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
  /** What it waits for, if that isn't only its turn. */
  readonly waitsFor?: "source" | "sign-in";
  /** It has failed because the server no longer has the files. */
  readonly isGone?: boolean;
}

const ASKED = { area: "settings", key: "downloads/asked" } as const;
/** How the keys of each Source's records begin. */
const records = { music: "downloads", "books-and-shows": "spoken-downloads" } as const;

/** The format of a file, why a file failed, or a Download whose notice the listener dismissed. */
const Part = Schema.Literals(["file", "failed", "dismissed"]);
type Part = typeof Part.Type;
/** Whose it is, then the part, then the file or the Download. */
const PartKey = Schema.fromJsonString(
  Schema.Tuple([Schema.String, Schema.String, Schema.String, Part, Schema.String]),
);

const MOST_ATTEMPTS = 5;
const LONGEST_WAIT = 300_000;

const newEntry = (file: FileToKeep): Entry => ({
  file,
  percent: 0,
  attempts: 0,
  isSetAside: false,
  failure: undefined,
});

/** The Source is the problem, and not a file. The diagnostics record has an entry for that already. */
class SourceAway extends Data.TaggedError("SourceAway")<{
  readonly waitsFor: "source" | "sign-in";
}> {}
const awayFor = ({ reason }: SourceFailure) =>
  new SourceAway({ waitsFor: reason === "sign-in-required" ? "sign-in" : "source" });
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
  let open:
    | {
        readonly owner: SourceDetails;
        readonly downloads: ReadonlyMap<string, Download>;
        readonly entries: Map<string, Entry>;
      }
    | undefined;
  let movingKey: string | undefined;
  let hasArrived = false;
  /** An earlier run of the app can have asked for it too. */
  let isKeptRunning = true;
  let finished = 0;
  /** How long to leave a Source that is away. */
  let sourceWait = 1000;
  /** Why the last attempt said nothing about its file. */
  let stalledBy: SourceAway["waitsFor"] | "network" | undefined;
  /** The Downloads whose failure has its notice now, and those whose notice was dismissed, by name. */
  const noticed = new Set<string>();
  const dismissed = new Set<string>();

  const waitsFor = () => (connection.getState().source ? stalledBy : "sign-in");
  const stateOf = ({ url, file: { key }, failure, attempts, isSetAside }: Entry): DownloadState => {
    if (url) return "downloaded";
    if (key === movingKey && hasArrived) return "under-way";
    if (failure) return "failed";
    return attempts > 0 && !isSetAside && !waitsFor() ? "retrying" : "waiting";
  };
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
  /** Where a Download stands as a whole. */
  const wholeState = (
    entries: ReadonlyArray<Entry>,
  ): Pick<DownloadProgress, "state" | "waitsFor" | "isGone"> => {
    const unfinished = entries.filter(({ url }) => !url);
    const states = unfinished.map(stateOf);
    if (states.length === 0) return { state: "downloaded" };
    if (states.includes("under-way")) return { state: "under-way" };
    if (states.every((state) => state === "failed"))
      return { state: "failed", isGone: unfinished.every(({ failure }) => failure === "missing") };
    if (states.includes("retrying")) return { state: "retrying" };
    const cause = waitsFor();
    const isStalled = unfinished.some(({ failure, isSetAside }) => !failure && !isSetAside);
    return {
      state: "waiting",
      ...(isStalled && cause !== undefined && cause !== "network" && { waitsFor: cause }),
    };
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
   * that several of them need are one cause, which one notice is enough for.
   */
  const updateNotices = Effect.suspend(() => {
    if (!open) return Effect.void;
    const { owner, downloads, entries } = open;
    const isAnyFailed = entries.values().some(({ failure }) => failure);
    if (!isAnyFailed && noticed.size === 0 && dismissed.size === 0) return Effect.void;
    const failed = new Map(
      Array.from(downloads).flatMap(([name, download]) => {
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

  const save = (owner: SourceDetails, downloads: ReadonlyMap<string, Download>) =>
    storage.write([
      { ...keyFor(owner), value: JSON.stringify({ downloads: Array.from(downloads.values()) }) },
      { ...LOST, value: undefined },
    ]);
  const readFormat = (owner: SourceDetails, key: string) =>
    Effect.map(storage.read(partKeyFor(owner, "file", key)), (stored) =>
      Option.getOrElse(
        Schema.decodeUnknownOption(SavedFormat)(stored),
        (): typeof SavedFormat.Type => ({}),
      ),
    );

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
    );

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
    for (const key of yield* storage.keys("downloads")) {
      const parsed = Option.getOrUndefined(Schema.decodeOption(PartKey)(key));
      if (!parsed) continue;
      const [record, address, username, part, name] = parsed;
      const isOwn = record === records[kind] && isSameAccount({ address, username }, owner);
      if (!isOwn || part === "file") continue;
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
    return { now: { owner, downloads, entries }, leftOver };
  });

  /** Removes all files of this Source, unless one of its accounts still has Downloads. */
  const tidy = Effect.gen(function* () {
    const begins = `["${records[kind]}",`;
    if ((yield* storage.keys("downloads")).some((key) => key.startsWith(begins))) return;
    for (const key of (yield* findFiles).keys()) yield* removeFile(key);
  });

  const stopRunning = Effect.suspend(() => {
    const done = { finished, total: finished };
    finished = 0;
    if (!isKeptRunning) return Effect.void;
    isKeptRunning = false;
    return downloader.keepRunning(kind, done);
  });
  const pending = () =>
    Array.from(open?.entries.values() ?? []).filter(
      ({ url, isSetAside, failure }) => !url && !isSetAside && !failure,
    );
  const keepRunning = Effect.suspend(() => {
    isKeptRunning = true;
    return downloader.keepRunning(kind, { finished, total: finished + pending().length });
  });

  /** One item can also fail while the Source answers, and mustn't hold up the others. */
  const blame = <Failure>(error: Failure) =>
    Effect.flatMap(findSourceProblem, (problem) => Effect.fail(problem ? awayFor(problem) : error));

  /** One attempt at one file. */
  const move = Effect.fnUntraced(function* (owner: SourceDetails, entry: Entry) {
    const { key } = entry.file;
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
        if (isSame && before.durationSeconds === length.durationSeconds) return;
        // What arrived of another kind of file can't be carried on.
        if (!isSame && before.contentType !== undefined) yield* removeFile(key);
        const format = {
          ...(contentType !== undefined && { contentType }),
          ...(codec !== undefined && { codec }),
          ...length,
        };
        yield* storage.write([
          { ...partKeyFor(owner, "file", key), value: JSON.stringify(format) },
        ]);
      }),
    );
    entry.url = yield* downloader.transfer(key, found).pipe(
      Effect.catchIf(
        // The Source has nothing to do with the others.
        ({ reason }) => reason !== "no-allowed-network" && reason !== "space",
        blame,
      ),
    );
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
      yield* logProblem("download.transfer", { error, item });
      // The others don't fit either.
      for (const other of pending()) other.isSetAside = true;
      return 0;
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
    while (true) {
      const waiting = connection.getState().source ? pending() : [];
      // One that failed lets the others go first.
      const fewest = waiting.reduce((least, { attempts }) => Math.min(least, attempts), Infinity);
      const next = waiting.find(({ attempts }) => attempts === fewest);
      if (!next) {
        yield* stopRunning;
        yield* Queue.take(wake);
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
    stalledBy = undefined;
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
    publish();
    yield* Deferred.succeed(opened, undefined);
    // Those that an earlier run of the app gave stay until they are dismissed.
    yield* updateNotices;
    if (!owner || !opening) return yield* stopRunning;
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

  /** Tries again what was only set aside. What has failed waits for the listener. */
  function wakeAll() {
    for (const entry of open?.entries.values() ?? []) entry.isSetAside = false;
    Queue.offerUnsafe(wake, undefined);
  }
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      connection.subscribe(({ source: now, reachability }, before) => {
        const isBack =
          (now && !before.source) || (before.reachability?.failure && !reachability?.failure);
        if (isBack) {
          stalledBy = undefined;
          sourceWait = 1000;
          for (const entry of open?.entries.values() ?? []) entry.attempts = 0;
          wakeAll();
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
      const percent =
        totalBytes && isSpokenFile(entry.file)
          ? Math.floor((receivedBytes / totalBytes) * 100)
          : entry.percent;
      if (hasArrived && percent === entry.percent) return Effect.void;
      hasArrived = true;
      stalledBy = undefined;
      entry.percent = percent;
      publish();
      return Effect.void;
    }),
  ).pipe(Effect.forkScoped);

  const askOnce = Effect.gen(function* () {
    if ((yield* storage.read(ASKED)) !== undefined) return;
    yield* storage.write([{ ...ASKED, value: "true" }]);
    yield* device.askPermission ?? Effect.void;
  });

  /** Runs a change to what is kept. If it can't be saved, a notice says so, and this gives false. */
  const change = (
    name: string,
    work: (now: NonNullable<typeof open>) => Effect.Effect<void, StorageFailure>,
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
        Effect.tap(() => device.clearNotice?.("download-unsaved") ?? Effect.void),
        Effect.as(true),
        Effect.catch(() =>
          Effect.as(device.tell?.({ type: "download-unsaved" }) ?? Effect.void, false),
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
        const url = entries.get(key)?.url;
        if (!url) return undefined;
        // Most files play without it too.
        const format = yield* Effect.orElseSucceed(readFormat(owner, key), () => ({}));
        files.push({ ...format, url });
      }
      const [first, ...others] = files;
      return first && ([first, ...others] as const);
    }),
    add: (download: Download) =>
      change(
        "add",
        Effect.fnUntraced(function* (now) {
          const { owner, entries } = now;
          const name = nameOf(download);
          const files = filesOf(download);
          if (now.downloads.has(name) || files.length === 0) return;
          const downloads = new Map(now.downloads).set(name, download);
          yield* save(owner, downloads);
          yield* revive(
            owner,
            files.flatMap(({ key }) => entries.get(key) ?? []),
          );
          for (const file of files)
            if (!entries.has(file.key)) entries.set(file.key, newEntry(file));
          open = { owner, downloads, entries };
          publish();
          yield* wakeUp;
          yield* Effect.forkIn(Effect.ignore(askOnce), scope);
        }),
      ),
    /** A file that another Download needs stays. Gives whether the Download is gone. */
    remove: (item: DownloadItem) =>
      Effect.suspend(() => {
        let leftOver: { readonly owner: SourceDetails; readonly keys: string[] } | undefined;
        return change(
          "remove",
          Effect.fnUntraced(function* ({ owner, entries, ...now }) {
            const downloads = new Map(now.downloads);
            if (!downloads.delete(nameOf(item))) return;
            yield* save(owner, downloads);
            const needed = new Set(
              Array.from(downloads.values()).flatMap((other) =>
                filesOf(other).map(({ key }) => key),
              ),
            );
            const keys = Array.from(entries.keys()).filter((key) => !needed.has(key));
            for (const key of keys) entries.delete(key);
            open = { owner, downloads, entries };
            publish();
            leftOver = { owner, keys };
            // It ends before its file goes, so that it can't leave another.
            if (movingKey !== undefined && !needed.has(movingKey)) yield* FiberHandle.clear(moving);
            // Otherwise the phone is kept running until the wait for these is over.
            if (pending().length === 0) yield* wakeUp;
          }),
        ).pipe(
          Effect.tap(() =>
            Effect.suspend(() => (leftOver ? clean(leftOver.owner, leftOver.keys) : Effect.void)),
          ),
          Effect.uninterruptible,
          Effect.annotateLogs({ source: kind }),
        );
      }),
    /** The system allows more while the app is open. */
    setForeground: (visible: boolean) =>
      visible
        ? Effect.andThen(
            Effect.sync(wakeAll),
            Effect.suspend(() => (movingKey === undefined ? Effect.void : keepRunning)),
          )
        : Effect.void,
  };
});
