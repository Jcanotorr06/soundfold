import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";
import type { StoreApi } from "zustand/vanilla";

import { askSource } from "./ask-source.ts";
import { DownloadFailure, type DownloaderService } from "./downloader.ts";
import {
  type DownloadItem,
  type FileToKeep,
  isOfSource,
  isSpokenDownload,
  isSpokenFile,
  keepingList,
  trackKey,
} from "./download-files.ts";
import { makeRoom, type MissingRoom } from "./download-room.ts";
import { logProblem } from "./observability.ts";
import { type AudioCapabilities, canPlay } from "./player.ts";
import type { Settings } from "./settings.ts";
import {
  type DownloadsDevice,
  type HeardKind,
  startSourceDownloads,
  type WorkOfSource,
} from "./source-downloads.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Book,
  type BooksAndShowsSourceService,
  type Episode,
  type MusicSourceService,
  SourceFailure,
  type SpokenItem,
} from "./sources.ts";
import {
  noStorage,
  type SourceKind,
  Storage,
  StorageFailure,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

export type { DownloadItem } from "./download-files.ts";
export type { DownloadState } from "./source-downloads.ts";

/** @public */
export type DownloadSettings = Pick<
  StoreApi<Pick<Settings, "downloadsOverCellular" | "downloadsLimitGigabytes">>,
  "getState" | "subscribe"
>;

interface DownloadsFrom<Source> {
  readonly source: Source;
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly storage: StorageService;
}

/** Outlasts the app, so that a dismissed notice stays away while Downloads still wait. */
const ROOM_DISMISSED = { area: "settings", key: "downloads/room-dismissed" } as const;

/** Gives one notice however many Downloads wait for room, and takes it away once none does. */
const tellRoomOnce = Effect.fnUntraced(function* (
  deviceStorage: StorageService,
  { tell = () => Effect.void, clearNotice = () => Effect.void }: DownloadsDevice,
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, deviceStorage),
    Effect.orElseSucceed(() => noStorage),
  );
  const turn = yield* Semaphore.make(1);
  /** What each Source waits for. It has no entry until it has looked. */
  const waits = new Map<SourceKind, MissingRoom | undefined>();
  /** What the notice says, also once it was dismissed. Undefined until both have looked. */
  let told: MissingRoom["of"] | "nothing" | undefined;
  const setDismissed = (value: "true" | undefined) =>
    Effect.catch(storage.write([{ ...ROOM_DISMISSED, value }]), (error) =>
      logProblem("download.save-failure", { error }),
    );
  return (kind: SourceKind, missing: MissingRoom | undefined) =>
    turn.withPermit(
      Effect.gen(function* () {
        waits.set(kind, missing);
        const all = Array.from(waits.values()).filter((one) => one !== undefined);
        // Of the two, only this needs something done outside Soundfold.
        const of = all.find((one) => one.of === "device")?.of ?? all[0]?.of;
        if (of === undefined) {
          // The other one can still find some of its own after a start.
          if (waits.size < 2 || told === "nothing") return;
          told = "nothing";
          yield* clearNotice("download-room");
          return yield* setDismissed(undefined);
        }
        if (told === of) return;
        told = of;
        if (of === "device")
          yield* logProblem("download.transfer", {
            error: new DownloadFailure({ reason: "space" }),
          });
        const dismissed = yield* Effect.orElseSucceed(
          storage.read(ROOM_DISMISSED),
          () => undefined,
        );
        if (dismissed !== undefined) return;
        // It can have said the other reason.
        yield* clearNotice("download-room");
        yield* tell({
          type: "download-waits",
          cause: "download-room",
          of,
          onDismiss: setDismissed("true"),
        });
      }),
    );
});

/** Lets both Sources use the one Downloader, and adds up what they have left for the system to show. */
const shareDownloader = Effect.fnUntraced(function* (
  downloader: DownloaderService,
  settings: DownloadSettings,
  storage: StorageService,
  device: DownloadsDevice,
) {
  /** What each Source has to do, or nothing once it is done. Missing until it has looked. */
  const left = new Map<SourceKind, WorkOfSource | undefined>();
  /** What those finished that have nothing left, while another goes on. */
  let finishedBefore = 0;
  const isAllowed = () => settings.getState().downloadsOverCellular;
  /** Tells the system what is left now, if anything is. */
  const report = Effect.suspend(() => {
    const works = Array.from(left.values()).filter((one) => one !== undefined);
    if (works.length === 0) return Effect.void;
    return downloader.keepRunning({
      finished: works.reduce((sum, { finished }) => sum + finished, finishedBefore),
      total: works.reduce((sum, { total }) => sum + total, finishedBefore),
      overCellular: isAllowed(),
    });
  });
  const cellular = {
    isAllowed,
    subscribe: (changed: () => void) =>
      settings.subscribe((now, before) => {
        if (now.downloadsOverCellular !== before.downloadsOverCellular) changed();
      }),
  };
  const changes = yield* Queue.sliding<void>(1);
  yield* Effect.acquireRelease(
    Effect.sync(() => cellular.subscribe(() => Queue.offerUnsafe(changes, undefined))),
    (stop) => Effect.sync(stop),
  );
  // The system then stops what it no longer allows, and says so once it allows more.
  yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(changes), report)));
  return {
    ...downloader,
    turn: yield* Semaphore.make(1),
    room: yield* makeRoom(downloader, settings),
    cellular,
    tellRoom: yield* tellRoomOnce(storage, device),
    keepRunning: (kind: SourceKind, work: WorkOfSource) =>
      Effect.suspend(() => {
        const isDone = work.finished === work.total;
        if (isDone) finishedBefore += work.finished;
        left.set(kind, isDone ? undefined : work);
        if (Array.from(left.values()).some((one) => one !== undefined)) return report;
        finishedBefore = 0;
        // The system may run the app only for what the other one still has to find.
        return left.size < 2 ? Effect.void : downloader.keepRunning(undefined);
      }),
  };
});

/**
 * Removes every file of a Source, whole or not, for when its data leaves the device. What a transfer under
 * way still leaves goes once the account has gone.
 */
export const removeDownloadedFiles = (
  { files, remove }: Pick<DownloaderService, "files" | "remove">,
  kind: SourceKind,
) =>
  files.pipe(
    Effect.flatMap((all) =>
      Effect.forEach(
        all.filter(({ key }) => isOfSource[kind](key)),
        ({ key }) => remove(key),
        { discard: true },
      ),
    ),
    Effect.tapError((error) => logProblem("download.remove", { error })),
    Effect.annotateLogs({ source: kind }),
    Effect.mapError(() => new StorageFailure({ reason: "unavailable" })),
  );

/** Keeps Tracks, Books and Episodes on the device. docs/downloads.md */
export const startDownloads = Effect.fnUntraced(function* (
  from: {
    readonly music: DownloadsFrom<Pick<MusicSourceService, "resolveTrack" | "checkReachability">>;
    readonly spoken: DownloadsFrom<
      Pick<BooksAndShowsSourceService, "resolveOriginals" | "checkReachability">
    >;
    /** For what belongs to neither of them. */
    readonly storage: StorageService;
  },
  oneDownloader: DownloaderService,
  capabilities: AudioCapabilities,
  settings: DownloadSettings,
  device: DownloadsDevice = {},
) {
  const downloader = yield* shareDownloader(oneDownloader, settings, from.music.storage, device);

  const resolveTrack = ({ item }: FileToKeep) =>
    Effect.map(from.music.source.resolveTrack(item.id, capabilities), ({ files: [file] }) => file);
  const resolveOriginal = Effect.fnUntraced(function* (file: FileToKeep) {
    if (!isSpokenFile(file)) return yield* Effect.die("A Track came from the wrong Source.");
    const { files } = yield* from.spoken.source.resolveOriginals(file.item);
    const original = files[file.index];
    // The server has other files for it by now.
    if (!original || files.length !== file.count || !canPlay(capabilities, original))
      return yield* new SourceFailure({ reason: "refused" });
    return original;
  });
  const music = yield* startSourceDownloads(
    "music",
    resolveTrack,
    askSource(from.music.source),
    downloader,
    from.music.connection,
    { ...device, storage: from.music.storage },
  );
  const spoken = yield* startSourceDownloads(
    "books-and-shows",
    resolveOriginal,
    askSource(from.spoken.source),
    downloader,
    from.spoken.connection,
    { ...device, storage: from.spoken.storage },
  );
  const pick = ({ owner, all, keepOnly }: typeof music) => ({ owner, all, keepOnly });
  const kept = { music: pick(music), "books-and-shows": pick(spoken) };
  const keepList = keepingList();
  const unfinished = () => keepList([...music.unfinished(), ...spoken.unfinished()]);
  const sourceOf = (item: DownloadItem) => (isSpokenDownload(item) ? spoken : music);

  return {
    /** Hears each change to anything below. */
    subscribe: (changed: () => void) => {
      const stopMusic = music.state.subscribe(changed);
      const stopSpoken = spoken.state.subscribe(changed);
      return () => {
        stopMusic();
        stopSpoken();
      };
    },
    /** How far the file of a Track is, whichever Download it is there for. */
    trackState: (trackId: string) => music.state.getState().files.get(trackKey(trackId)),
    /**
     * All that is whole on the device, whichever Download it is there for. It is the same list until
     * something joins or leaves it.
     */
    downloadedIds: (kind: HeardKind) => (kind === "track" ? music : spoken).downloadedIds(kind),
    /** How much of it is on the device, or nothing without a Download of its own. */
    progress: (item: DownloadItem) => sourceOf(item).progress(item),
    /** What isn't all on the device, for the Downloads page. It is the same list until that changes. */
    unfinished,
    /** How much space all Downloads take, and how much they may. */
    room: downloader.room.state,
    /** For a Download that has failed. */
    tryAgain: (item: DownloadItem) => sourceOf(item).tryAgain(item),
    /** How many Downloads there are, and how large their files are together, if the device can tell. */
    summary: Effect.map(
      Effect.orElseSucceed(oneDownloader.spaceUsedBytes, () => undefined),
      (bytes) => ({
        count: music.count() + spoken.count(),
        unfinished: unfinished().length,
        bytes,
      }),
    ),
    /** The files of a Track, a Book or an Episode in order, once all of them are on the device. */
    find: (item: SpokenItem | { readonly kind: "track"; readonly id: string }) =>
      item.kind === "track" ? music.find({ key: trackKey(item.id) }) : spoken.find(item),
    /** Takes the Tracks that it has now. One that is added to a playlist later isn't Downloaded. */
    add: (
      item: { readonly kind: "track" | "album" | "playlist"; readonly id: string },
      trackIds: ReadonlyArray<string>,
    ) => music.add({ kind: item.kind, id: item.id, trackIds }),
    /** Whether the new Episodes of a Show are Downloaded by themselves. */
    isAutomatic: (showId: string) => spoken.automatic.isOn(showId),
    /** Turned off, what is there by itself stays until it was heard. */
    setAutomatic: (showId: string, on: boolean) => spoken.automatic.set(showId, on),
    /** How many Downloads a Source has, unfinished ones included. */
    countOf: (kind: SourceKind) => kept[kind].all().length,
    /** For `followGoneDownloads` and `startAutomaticDownloads`. */
    kept,
    /** Waits until it is known what is Downloaded from either Source, or that this can't be read. */
    opened: Effect.andThen(music.opened, spoken.opened),
    /** For `startAutomaticDownloads`. */
    automatic: spoken.automatic,
    /**
     * Whether the listener's setting allows the network, also while nothing is moved. If it allows any,
     * this is also true without one, and asking the server then tells.
     */
    hasAllowedNetwork: Effect.suspend(() =>
      downloader.cellular.isAllowed() ? Effect.succeed(true) : oneDownloader.hasAllowedNetwork,
    ),
    addSpoken: (item: Book | Episode) =>
      spoken.add(
        "showId" in item
          ? { kind: "episode", id: item.id, showId: item.showId }
          : { kind: "book", id: item.id, fileCount: item.parts?.length ?? 1 },
      ),
    /**
     * Whether the device plays a Book or an Episode as it is. Any other only streams. Nothing until the
     * library knows what its files are.
     */
    canKeep: ({ formats }: Book | Episode) => {
      const known = formats?.filter(({ contentType }) => contentType !== undefined);
      if (!known?.every((format) => canPlay(capabilities, format))) return known && false;
      return known.length === formats?.length ? true : undefined;
    },
    remove: (item: DownloadItem) => sourceOf(item).remove(item),
    /** The system allows more while the app is open. */
    setForeground: (visible: boolean) =>
      Effect.andThen(music.setForeground(visible), spoken.setForeground(visible)),
  };
});

export type RunningDownloads = Effect.Success<ReturnType<typeof startDownloads>>;
