import * as Cause from "effect/Cause";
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

import type { DownloaderService, DownloadFailure } from "./downloader.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import { logOperation, logProblem } from "./observability.ts";
import type { AudioCapabilities, PlaybackFile } from "./player.ts";
import {
  accountChangesOf,
  accountOf,
  isSameAccount,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import { type MusicSourceService, SourceFailure } from "./sources.ts";
import {
  LOST_DOWNLOADS,
  noStorage,
  Storage,
  StorageFailure,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const Format = {
  contentType: Schema.optionalKey(Schema.String),
  codec: Schema.optionalKey(Schema.String),
};
const SavedFormat = Schema.fromJsonString(Schema.Struct(Format));
const SavedDownload = Schema.Struct({
  kind: Schema.Literals(["track", "album", "playlist"]),
  id: Schema.NonEmptyString,
  trackIds: Schema.Array(Schema.NonEmptyString),
});
const Saved = Schema.fromJsonString(Schema.Struct({ downloads: Schema.Array(SavedDownload) }));

/** One thing that the listener Downloaded, with the Tracks that it had then. */
type Download = typeof SavedDownload.Type;
/** @public */
export type DownloadItem = Pick<Download, "kind" | "id">;

/** A Track that at least one Download needs. Whether it is on the device, only the files say. */
interface Entry {
  readonly id: string;
  /** Where the file is. Missing until all of it has arrived. */
  url?: Redacted.Redacted;
  /** How often it failed while the server answered. */
  attempts: number;
  /** It isn't tried until the app or the Source comes back. */
  isSetAside: boolean;
}

/** @public */
export type DownloadState = "waiting" | "under-way" | "downloaded";

interface DownloadsState {
  /** Every Track that a Download needs, by its ID. */
  readonly tracks: ReadonlyMap<string, DownloadState>;
  readonly downloads: ReadonlyMap<string, Download>;
}

const ASKED = { area: "settings", key: "downloads/asked" } as const;
const keyFor = ({ address, username }: SourceDetails) =>
  ({ area: "downloads", key: JSON.stringify(["downloads", address, username]) }) as const;

/**
 * Each Track's is on its own, because the list of a long playlist would otherwise be saved again for each
 * of its Tracks.
 */
const formatKeyFor = ({ address, username }: SourceDetails, trackId: string) =>
  ({
    area: "downloads",
    key: JSON.stringify(["downloads", address, username, "track", trackId]),
  }) as const;

const nameOf = ({ kind, id }: DownloadItem) => `${kind}/${id}`;

/** What the Downloader calls the file of a Track. */
const TRACK = "track-";
const fileKey = (trackId: string) => `${TRACK}${trackId}`;

const MOST_ATTEMPTS = 5;
const LONGEST_WAIT = 300_000;

/** Whether the Source is the problem, and not this Track. */
function isSourceAway(failure: SourceFailure | DownloadFailure | StorageFailure) {
  return (
    failure instanceof SourceFailure &&
    !["missing", "refused", "invalid-reply"].includes(failure.reason)
  );
}

/** Downloads also play while the account has to sign in again. */
const remembered = (status: SourceStatus): SourceStatus => ({
  ...status,
  source: accountOf(status),
});

/**
 * Keeps Tracks on the device, and moves their files one at a time. docs/downloads.md
 *
 * A Download is saved before its file is asked for, and forgotten before its file is removed. So a file
 * without a saved Download is left over from an app that was killed, and goes at the next start.
 */
export const startDownloads = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "resolveTrack">,
  downloader: DownloaderService,
  capabilities: AudioCapabilities,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  device: {
    readonly storage: StorageService;
    readonly tell?: (notice: Notice) => Effect.Effect<void>;
    readonly clearNotice?: (cause: NoticeCause) => Effect.Effect<void>;
    /** Runs once, at the first Download on this device. The Download doesn't wait for it. */
    readonly askPermission?: Effect.Effect<void>;
  },
) {
  const scope = yield* Effect.scope;
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const store = createStore<DownloadsState>(() => ({ tracks: new Map(), downloads: new Map() }));
  /** Held while what is saved and the files have to stay in step. */
  const editing = yield* Semaphore.make(1);
  const wake = yield* Queue.sliding<void>(1);
  const wakeUp = Effect.asVoid(Queue.offer(wake, undefined));
  const moving =
    yield* FiberHandle.make<
      Result.Result<void, SourceFailure | DownloadFailure | StorageFailure>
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
  let movingId: string | undefined;
  let hasArrived = false;
  /** An earlier run of the app can have asked for it too. */
  let isKeptRunning = true;
  let finished = 0;
  /** How long to leave a Source that is away. */
  let sourceWait = 1000;

  const stateOf = (id: string, { url }: Entry): DownloadState =>
    url ? "downloaded" : id === movingId && hasArrived ? "under-way" : "waiting";
  /** What `progress` counted since the last change. */
  const counted = new Map<string, { readonly finished: number; readonly total: number }>();
  const publish = () => {
    counted.clear();
    store.setState({
      tracks: new Map(Array.from(open?.entries ?? [], ([id, entry]) => [id, stateOf(id, entry)])),
      downloads: open?.downloads ?? new Map(),
    });
  };

  const save = (owner: SourceDetails, downloads: ReadonlyMap<string, Download>) =>
    storage.write([
      { ...keyFor(owner), value: JSON.stringify({ downloads: Array.from(downloads.values()) }) },
      { ...LOST_DOWNLOADS, value: undefined },
    ]);
  const readFormat = (owner: SourceDetails, id: string) =>
    Effect.map(storage.read(formatKeyFor(owner, id)), (stored) =>
      Option.getOrElse(
        Schema.decodeUnknownOption(SavedFormat)(stored),
        (): typeof SavedFormat.Type => ({}),
      ),
    );

  const removeFile = (id: string) =>
    downloader
      .remove(fileKey(id))
      .pipe(Effect.catch((error) => logProblem("download.remove", { error })));

  /** Its format goes first, because a file that is left over is found again. */
  const forget = (owner: SourceDetails, id: string) =>
    Effect.andThen(
      storage
        .write([{ ...formatKeyFor(owner, id), value: undefined }])
        .pipe(Effect.catch((error) => logProblem("download.remove", { error }))),
      removeFile(id),
    );

  const findFiles = Effect.map(
    downloader.files,
    (files) =>
      new Map(
        files.flatMap(({ key, url }) =>
          key.startsWith(TRACK) ? [[key.slice(TRACK.length), url] as const] : [],
        ),
      ),
  );

  /** Removes the files that no Download needs. Another change can come between two of them. */
  const clean = (owner: SourceDetails, ids: ReadonlyArray<string>) =>
    Effect.forEach(
      ids,
      (id) =>
        editing.withPermit(
          Effect.suspend(() =>
            // It may have been Downloaded again, or belong to another account by now.
            open?.owner === owner && !open.entries.has(id) ? forget(owner, id) : Effect.void,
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
      Option.isNone(decoded) &&
      (stored !== undefined || (yield* storage.read(LOST_DOWNLOADS)) !== undefined);
    let saved = Option.isSome(decoded) ? decoded.value.downloads : [];
    if (isDamaged) {
      yield* logProblem("downloads.read", { error: new StorageFailure({ reason: "damaged" }) });
      // The whole files say what was Downloaded.
      saved = Array.from(files).flatMap(([id, url]) =>
        url ? [{ kind: "track" as const, id, trackIds: [id] }] : [],
      );
    }
    const downloads = new Map(saved.map((download) => [nameOf(download), download]));
    if (isDamaged) yield* save(owner, downloads);
    const entries = new Map<string, Entry>();
    for (const id of saved.flatMap(({ trackIds }) => trackIds)) {
      const url = files.get(id);
      entries.set(id, { id, attempts: 0, isSetAside: false, ...(url && { url }) });
    }
    const leftOver = Array.from(files.keys()).filter((id) => !entries.has(id));
    return { now: { owner, downloads, entries }, leftOver };
  });

  /** Removes all files, unless an account still has Downloads. */
  const tidy = Effect.gen(function* () {
    if ((yield* storage.keys("downloads")).length > 0) return;
    for (const id of (yield* findFiles).keys()) yield* removeFile(id);
  });

  const stopRunning = Effect.suspend(() => {
    finished = 0;
    if (!isKeptRunning) return Effect.void;
    isKeptRunning = false;
    return downloader.keepRunning(undefined);
  });
  const pending = () =>
    Array.from(open?.entries.values() ?? []).filter((entry) => !entry.url && !entry.isSetAside);
  const keepRunning = Effect.suspend(() => {
    isKeptRunning = true;
    return downloader.keepRunning({
      finished,
      total: finished + pending().length,
      // The setting for it comes with the limits on Downloads.
      overCellular: false,
    });
  });

  /** One attempt at one file. */
  const move = Effect.fnUntraced(function* (owner: SourceDetails, entry: Entry) {
    const { id } = entry;
    const { files } = yield* source.resolveTrack(id, capabilities);
    const [file] = files;
    const { contentType, codec } = file;
    yield* editing.withPermit(
      Effect.gen(function* () {
        // It was removed just before this began.
        if (open?.entries.get(id) !== entry) return yield* Effect.interrupt;
        const before = yield* readFormat(owner, id);
        if (before.contentType === contentType && before.codec === codec) return;
        // What arrived of another kind of file can't be carried on.
        if (before.contentType !== undefined) yield* removeFile(id);
        const format = {
          ...(contentType !== undefined && { contentType }),
          ...(codec !== undefined && { codec }),
        };
        yield* storage.write([{ ...formatKeyFor(owner, id), value: JSON.stringify(format) }]);
      }),
    );
    entry.url = yield* downloader.transfer(fileKey(id), file).pipe(
      Effect.tapError((error) =>
        // That is no problem, but how the listener wants it.
        error.reason === "no-allowed-network"
          ? Effect.void
          : logProblem("download.transfer", { error, item: { kind: "track", id } }),
      ),
    );
    finished += 1;
  });

  /** Tries the next file, and gives how long to wait after that. */
  const moveNext = Effect.fnUntraced(function* (owner: SourceDetails, entry: Entry) {
    yield* keepRunning;
    const { id } = entry;
    movingId = id;
    hasArrived = false;
    const exit = yield* FiberHandle.run(moving, Effect.result(move(owner, entry))).pipe(
      Effect.flatMap(Fiber.await),
      Effect.onInterrupt(() => FiberHandle.clear(moving)),
      Effect.ensuring(
        Effect.sync(() => {
          movingId = undefined;
        }),
      ),
    );
    publish();
    if (Exit.isFailure(exit)) {
      // It was removed meanwhile.
      if (Cause.hasInterruptsOnly(exit.cause)) return 0;
      return yield* Effect.failCause(exit.cause);
    }
    if (Result.isSuccess(exit.value)) {
      sourceWait = 1000;
      return 0;
    }
    const { failure } = exit.value;
    // A "running" event ends the wait.
    if (failure.reason === "no-allowed-network") return Infinity;
    if (isSourceAway(failure)) {
      const wait = sourceWait;
      sourceWait = Math.min(wait * 2, LONGEST_WAIT);
      return wait;
    }
    sourceWait = 1000;
    if (failure.reason === "space") {
      // The others don't fit either.
      for (const other of pending()) other.isSetAside = true;
      return 0;
    }
    entry.attempts += 1;
    entry.isSetAside = entry.attempts >= MOST_ATTEMPTS || failure.reason === "missing";
    return entry.isSetAside ? 0 : 1000 * 2 ** (entry.attempts - 1);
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
    publish();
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
    Effect.forkScoped,
  );

  /** Tries everything again that isn't here yet. */
  function tryAll() {
    for (const entry of open?.entries.values() ?? []) {
      entry.attempts = 0;
      entry.isSetAside = false;
    }
    Queue.offerUnsafe(wake, undefined);
  }
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      connection.subscribe(({ source: now, reachability }, before) => {
        const isBack =
          (now && !before.source) || (before.reachability?.failure && !reachability?.failure);
        if (isBack) tryAll();
      }),
    ),
    (unsubscribe) => Effect.sync(unsubscribe),
  );
  const events = yield* downloader.observe;
  yield* Stream.runForEach(events, (event) =>
    Effect.suspend(() => {
      if (event.type === "running") return wakeUp;
      if (movingId === undefined || hasArrived || event.key !== fileKey(movingId))
        return Effect.void;
      hasArrived = true;
      publish();
      return Effect.void;
    }),
  ).pipe(Effect.forkScoped);

  const askOnce = Effect.gen(function* () {
    if ((yield* storage.read(ASKED)) !== undefined) return;
    yield* storage.write([{ ...ASKED, value: "true" }]);
    yield* device.askPermission ?? Effect.void;
  });

  /** Runs a change to what is kept, and says so if it can't be saved. */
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
        Effect.tap(() => device.clearNotice?.("download-unsaved") ?? Effect.void),
        Effect.catch(() => device.tell?.({ type: "download-unsaved" }) ?? Effect.void),
        Effect.uninterruptible,
      ),
    );

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /**
     * How many of its Tracks are on the device, or nothing without a Download of its own. It is the same
     * object until something changes.
     */
    progress: (item: DownloadItem) => {
      const name = nameOf(item);
      const { tracks, downloads } = store.getState();
      const trackIds = downloads.get(name)?.trackIds;
      if (!trackIds) return undefined;
      const here = () => trackIds.filter((id) => tracks.get(id) === "downloaded").length;
      const progress = counted.get(name) ?? { finished: here(), total: trackIds.length };
      counted.set(name, progress);
      return progress;
    },
    /** The file of a Track, once all of it is on the device. */
    find: Effect.fnUntraced(function* (trackId: string) {
      yield* Deferred.await(opened);
      const url = open?.entries.get(trackId)?.url;
      if (!open || !url) return undefined;
      // Most files play without it too.
      const format = yield* Effect.orElseSucceed(readFormat(open.owner, trackId), () => ({}));
      return { ...format, url } satisfies Omit<PlaybackFile, "durationSeconds">;
    }),
    /** Takes the Tracks that it has now. One that is added to a playlist later isn't Downloaded. */
    add: ({ kind, id }: DownloadItem, trackIds: ReadonlyArray<string>) =>
      change(
        "add",
        Effect.fnUntraced(function* (now) {
          const { owner, entries } = now;
          const name = nameOf({ kind, id });
          if (now.downloads.has(name) || trackIds.length === 0) return;
          const download = { kind, id, trackIds };
          const downloads = new Map(now.downloads).set(name, download);
          yield* save(owner, downloads);
          for (const trackId of trackIds)
            if (!entries.has(trackId))
              entries.set(trackId, { id: trackId, attempts: 0, isSetAside: false });
          open = { owner, downloads, entries };
          publish();
          yield* wakeUp;
          yield* Effect.forkIn(Effect.ignore(askOnce), scope);
        }),
      ),
    /** A Track that another Download needs keeps its file. */
    remove: (item: DownloadItem) =>
      Effect.suspend(() => {
        let leftOver: { readonly owner: SourceDetails; readonly ids: string[] } | undefined;
        return change(
          "remove",
          Effect.fnUntraced(function* ({ owner, entries, ...now }) {
            const downloads = new Map(now.downloads);
            if (!downloads.delete(nameOf(item))) return;
            yield* save(owner, downloads);
            const needed = new Set(
              Array.from(downloads.values()).flatMap(({ trackIds }) => trackIds),
            );
            const ids = Array.from(entries.keys()).filter((id) => !needed.has(id));
            for (const id of ids) entries.delete(id);
            open = { owner, downloads, entries };
            publish();
            leftOver = { owner, ids };
            // It ends before its file goes, so that it can't leave another.
            if (movingId !== undefined && !needed.has(movingId)) yield* FiberHandle.clear(moving);
            // Otherwise the phone is kept running until the wait for these is over.
            if (pending().length === 0) yield* wakeUp;
          }),
        ).pipe(
          Effect.andThen(
            Effect.suspend(() => (leftOver ? clean(leftOver.owner, leftOver.ids) : Effect.void)),
          ),
          Effect.uninterruptible,
        );
      }),
    /** The system allows more while the app is open. */
    setForeground: (visible: boolean) =>
      visible
        ? Effect.andThen(
            Effect.sync(tryAll),
            Effect.suspend(() => (movingId === undefined ? Effect.void : keepRunning)),
          )
        : Effect.void,
  };
});

export type RunningDownloads = Effect.Success<ReturnType<typeof startDownloads>>;
