import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { StoreApi } from "zustand/vanilla";

import { askSource } from "./ask-source.ts";
import type { DownloaderService } from "./downloader.ts";
import {
  type DownloadItem,
  type FileToKeep,
  isSpokenDownload,
  isSpokenFile,
  trackKey,
} from "./download-files.ts";
import { type AudioCapabilities, canPlay } from "./player.ts";
import {
  type DownloadsDevice,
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
import type { SourceKind, StorageService } from "./storage.ts";

export type { DownloadItem } from "./download-files.ts";
export type { DownloadState } from "./source-downloads.ts";

interface DownloadsFrom<Source> {
  readonly source: Source;
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly storage: StorageService;
}

/** Lets both Sources use the one Downloader, and adds up what they have left for the system to show. */
const shareDownloader = Effect.fnUntraced(function* (downloader: DownloaderService) {
  /** What each Source has to do, or nothing once it is done. Missing until it has looked. */
  const left = new Map<SourceKind, WorkOfSource | undefined>();
  /** What those finished that have nothing left, while another goes on. */
  let finishedBefore = 0;
  return {
    ...downloader,
    turn: yield* Semaphore.make(1),
    keepRunning: (kind: SourceKind, work: WorkOfSource) =>
      Effect.suspend(() => {
        const isDone = work.finished === work.total;
        if (isDone) finishedBefore += work.finished;
        left.set(kind, isDone ? undefined : work);
        const works = Array.from(left.values()).filter((one) => one !== undefined);
        if (works.length === 0) {
          finishedBefore = 0;
          // The system may run the app only for what the other one still has to find.
          return left.size < 2 ? Effect.void : downloader.keepRunning(undefined);
        }
        return downloader.keepRunning({
          finished: works.reduce((sum, { finished }) => sum + finished, finishedBefore),
          total: works.reduce((sum, { total }) => sum + total, finishedBefore),
          // The setting for it comes with the limits on Downloads.
          overCellular: false,
        });
      }),
  };
});

/** Keeps Tracks, Books and Episodes on the device. docs/downloads.md */
export const startDownloads = Effect.fnUntraced(function* (
  from: {
    readonly music: DownloadsFrom<Pick<MusicSourceService, "resolveTrack" | "checkReachability">>;
    readonly spoken: DownloadsFrom<
      Pick<BooksAndShowsSourceService, "resolveOriginals" | "checkReachability">
    >;
  },
  oneDownloader: DownloaderService,
  capabilities: AudioCapabilities,
  device: DownloadsDevice = {},
) {
  const downloader = yield* shareDownloader(oneDownloader);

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
  let listed: ReadonlyArray<DownloadItem> = [];
  const unfinished = () => {
    const now = [...music.unfinished(), ...spoken.unfinished()];
    if (now.length !== listed.length || now.some((item, index) => item !== listed[index]))
      listed = now;
    return listed;
  };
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
    /** How much of it is on the device, or nothing without a Download of its own. */
    progress: (item: DownloadItem) => sourceOf(item).progress(item),
    /** What isn't all on the device, for the Downloads page. It is the same list until that changes. */
    unfinished,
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
