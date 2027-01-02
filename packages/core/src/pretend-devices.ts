import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startCore } from "./core.ts";
import { currentItem } from "./listening.ts";
import { startMusicPlays } from "./music-plays.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { makeNotices } from "./notices.ts";
import { type Medium, type PlaybackItem, Player, PlayerFailure } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServerWith } from "./pretend-server.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Book,
  BooksAndShowsSource,
  type BooksAndShowsSourceService,
  MusicSource,
  type MusicSourceService,
  type Progress,
  SourceFailure,
  type SpokenItem,
  type Track,
} from "./sources.ts";
import { type EpisodeInShow, SpokenOnDevice, type SpokenSettings } from "./spoken-places.ts";
import type { StorageService } from "./storage.ts";

const track = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  albumId: "album",
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 600,
});
export const album = [track("1"), track("2")];
export const otherAlbum = [track("3"), track("4")];

const book = (id: string): Book => ({
  id,
  title: `Book ${id}`,
  authors: ["Author"],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [],
  updatedAt: 1,
});
export const books = [book("tides"), book("light")];
export const episodeOf = (id: string, showId = "signal"): EpisodeInShow => ({
  id,
  title: `${id.charAt(0).toUpperCase()}${id.slice(1)}`,
  showId,
  durationSeconds: 1800,
  show: { id: showId, title: "Signal" },
});
const pilot = episodeOf("pilot");

export const makeServer = makePretendServerWith([...album, ...otherAlbum]);
export type Server = Effect.Success<typeof makeServer>;
export const MINUTE = 60;

export const media = {
  files: [{ url: Redacted.make("fixture://file"), durationSeconds: 60 }],
} as const;
const unreachable = Effect.fail(new SourceFailure({ reason: "unreachable" }));
const rejected = Effect.fail(new SourceFailure({ reason: "sign-in-required" }));

/** The requests of one device, which fail while its own connection is gone or its sign-in is rejected. */
const makeLine = () => {
  /** How many more requests and replies get through. */
  const line = { left: Infinity, isRejected: false };
  const step = Effect.suspend(() =>
    line.left-- > 0 ? (line.isRejected ? rejected : Effect.void) : unreachable,
  );
  const over = <A, R>(request: Effect.Effect<A, SourceFailure, R>) =>
    Effect.andThen(step, Effect.tap(request, step));
  return Object.assign(line, {
    music: (source: ReturnType<Server["music"]>) => ({
      ...source,
      readQueue: over(source.readQueue ?? Effect.undefined),
      saveQueue: (queue: Parameters<NonNullable<typeof source.saveQueue>>[0]) =>
        over(source.saveQueue?.(queue) ?? Effect.void),
      readNowPlaying: over(source.readNowPlaying ?? Effect.succeed([])),
      reportNowPlaying: (...now: Parameters<NonNullable<typeof source.reportNowPlaying>>) =>
        over(source.reportNowPlaying?.(...now) ?? Effect.void),
      reportStopped: (...now: Parameters<NonNullable<typeof source.reportStopped>>) =>
        over(source.reportStopped?.(...now) ?? Effect.void),
      reportPlay: (...play: Parameters<typeof source.reportPlay>) =>
        over(source.reportPlay(...play)),
      readLastPlayedAt: (id: string) => over(source.readLastPlayedAt(id)),
    }),
    spoken: (source: BooksAndShowsSourceService): BooksAndShowsSourceService => ({
      ...source,
      readAllProgress: over(source.readAllProgress),
      readProgress: (item) => over(source.readProgress(item)),
      saveProgress: (...saved) => over(source.saveProgress(...saved)),
      dismiss: (item) => over(source.dismiss(item)),
      readUpNext: over(source.readUpNext),
      changeUpNext: (...edit) => over(source.changeUpNext(...edit)),
    }),
  });
};

/**
 * Soundfold on one device, with both Sources. Every device is signed in to the same account. It is never
 * closed, because closing it is another thing than killing it.
 */
export const openDevice = Effect.fnUntraced(function* (
  server: Server,
  name: string,
  {
    storage: kept,
    music: changeMusic = (source) => source,
    spoken: changeSpoken = (source) => source,
    shelf = createStore<ReadonlyArray<Book>>(() => books),
    failsOn = () => undefined,
    episodes = [pilot],
    downloaded,
    streamSpoken = () => Effect.succeed(media),
    isOffline = false,
    isSignInRejected = false,
    progress = () => undefined,
  }: {
    /** That of an earlier run, to restart it. */
    readonly storage?: StorageService;
    readonly music?: (source: MusicSourceService) => MusicSourceService;
    readonly spoken?: (source: BooksAndShowsSourceService) => BooksAndShowsSourceService;
    /** The Books that the library has by now. */
    readonly shelf?: Pick<ReturnType<typeof makeShelf>, "getState" | "subscribe">;
    /** Why the player can't play an item, if it can't. */
    readonly failsOn?: (item: PlaybackItem) => PlayerFailure["reason"] | undefined;
    /** What the server gives for a Book or an Episode that isn't Downloaded. */
    readonly streamSpoken?: BooksAndShowsSourceService["resolveSpoken"];
    /** Every Episode, those of one Show in the order in which they were published. */
    readonly episodes?: ReadonlyArray<EpisodeInShow>;
    /** The IDs of what is Downloaded. Without it, this device can't Download, like a browser. */
    readonly downloaded?: ReadonlySet<string>;
    /** Whether the app opens without a connection. */
    readonly isOffline?: boolean;
    /** Whether the servers had already rejected the sign-in when the player started. */
    readonly isSignInRejected?: boolean;
    /** What the library's own copy says of the progress on the server. */
    readonly progress?: (item: SpokenItem) => Progress | undefined;
  } = {},
) {
  const [music, spoken] = [server.music(), server.booksAndShows()];
  for (const source of [music, spoken])
    yield* source.signIn(
      "fixture://home",
      { kind: "password", username: "fixture", password: Redacted.make("fixture-password") },
      () => Effect.void,
    );
  const storage = kept ?? (yield* makePretendStorage);
  const line = makeLine();
  if (isOffline) line.left = 0;
  line.isRejected = isSignInRejected;
  const [musicSource, spokenSource] = [
    line.music(changeMusic(music)),
    line.spoken(changeSpoken(spoken)),
  ];
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const account = { address: "fixture://home", username: "fixture" };
  const rejection = {
    source: undefined,
    reachability: {
      failure: "sign-in-required",
      lastReached: 0,
      showInLibrary: true,
      checking: false,
    },
  } as const;
  const connection = createStore<SourceStatus>(() => ({
    source: account,
    remembered: account,
    storageUnavailable: false,
    ...(isSignInRejected && rejection),
  }));
  const scope = Scope.makeUnsafe();
  const plays = yield* startMusicPlays(musicSource, connection, storage, () => undefined).pipe(
    Scope.provide(scope),
  );
  const settings = createStore<SpokenSettings & Pick<Settings, "replayGain">>(() => ({
    replayGain: "automatic",
    bookSpeed: 1,
    bookBackSeconds: 15,
    bookForwardSeconds: 30,
    showSpeed: 1,
    showBackSeconds: 15,
    showForwardSeconds: 30,
    goBackOnResume: true,
  }));
  const downloads = downloaded && {
    downloads: {
      find: ({ id }: { readonly id: string }) =>
        Effect.succeed(
          downloaded.has(id) ? ([{ url: Redacted.make(`device://${id}`) }] as const) : undefined,
        ),
    },
  };
  const covers = { shown: () => undefined, load: () => Effect.succeed("device://cover") };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, {
      ...device.player,
      prepare: (plan) =>
        device.player.prepare({
          ...plan,
          resolve: (item) => {
            const reason = failsOn(item);
            // Never at once, because a real player looks it up while it is told to play.
            return reason
              ? Effect.andThen(Effect.yieldNow, Effect.fail(new PlayerFailure({ reason })))
              : plan.resolve(item);
          },
        }),
    }),
    Effect.provideService(MusicSource, musicSource),
    Effect.provideService(BooksAndShowsSource, {
      ...spokenSource,
      resolveSpoken: streamSpoken,
    }),
    Effect.provideService(MusicOnDevice, {
      connection,
      covers,
      storage,
      settings,
      notices,
      plays,
      deviceName: () => name,
      ...downloads,
    }),
    Effect.provideService(SpokenOnDevice, {
      connection,
      library: {
        books: {
          state: shelf,
          covers,
          book: (id) => shelf.getState().find((one) => one.id === id),
          nextInSeries: () => undefined,
          progress: (id) => progress({ kind: "book", id }),
        },
        shows: {
          state: shelf,
          episode: (id) => episodes.find((one) => one.id === id),
          nextInShow: ({ id, showId }) =>
            episodes
              .slice(episodes.findIndex((one) => one.id === id) + 1)
              .find((one) => one.showId === showId),
          progress: (id) => progress({ kind: "episode", id }),
          followPlaces: () => undefined,
          finished: Stream.empty,
        },
      },
      storage,
      settings,
      notices,
      ...downloads,
    }),
    Scope.provide(scope),
  );
  const { player } = core.commands;
  // An empty Queue is read twice.
  yield* TestClock.adjust("1 second");
  return {
    ...device,
    ...player,
    storage,
    editUpNext: core.commands.upNext,
    upNext: () => core.upNext?.state.getState()?.map(({ id }) => id),
    /** What the app last heard about the connection to both Sources, which can be out of date. */
    setReachability: (failure: SourceFailure["reason"] | undefined) =>
      connection.setState({
        reachability: { failure, lastReached: 0, showInLibrary: false, checking: false },
      }),
    state: core.state.getState,
    /** Its connection goes, and only its own. */
    cut: Effect.sync(() => {
      line.left = 0;
    }),
    /**
     * Its connection returns, which every part that waits for it hears of. It can be lost again after some
     * requests and replies.
     */
    reconnect: (steps = Infinity) =>
      Effect.suspend(() => {
        line.left = steps;
        return Effect.all(
          [
            plays.refresh,
            core.retryQueue,
            core.upNext?.refresh ?? Effect.void,
            core.commands.booksAndShows.retryProgress,
            core.lookElsewhere,
          ],
          { discard: true },
        );
      }).pipe(Effect.andThen(TestClock.adjust("1 second"))),
    /** Both servers reject the sign-in, such as when the app was away for too long. */
    rejectSignIn: Effect.suspend(() => {
      line.isRejected = true;
      connection.setState(rejection);
      return settle;
    }),
    /** The listener signs in to the same account again. */
    signInAgain: Effect.suspend(() => {
      line.isRejected = false;
      const { reachability: _, ...status } = connection.getState();
      connection.setState({ ...status, source: { ...account } }, true);
      return TestClock.adjust("1 second");
    }),
    /** As when the app comes back after a while. */
    lookElsewhere: TestClock.adjust("30 seconds").pipe(
      Effect.andThen(core.lookElsewhere),
      Effect.andThen(TestClock.adjust("1 second")),
    ),
    /** As when a Source can be reached again. */
    lookNow: Effect.andThen(core.lookElsewhere, TestClock.adjust("1 second")),
    notice: () => notices.state.getState().notice,
    actOnNotice: Effect.suspend(() => notices.act(notices.state.getState().notice?.id ?? 0)).pipe(
      Effect.andThen(settle),
    ),
    dismissNotice: Effect.suspend(() =>
      notices.dismiss(notices.state.getState().notice?.id ?? 0),
    ).pipe(Effect.andThen(settle)),
    start: (medium: Medium) =>
      medium === "music"
        ? player.playAlbum(album, 0)
        : medium === "audiobook"
          ? player.playBook("tides")
          : player.playEpisode("pilot"),
  };
});
export type Device = Effect.Success<ReturnType<typeof openDevice>>;
export const makeShelf = () => createStore<ReadonlyArray<Book>>(() => books);

export const settle = TestClock.adjust(0);
/** Time passes for everyone. Those that play go on. */
export const pass = (seconds: number, ...devices: ReadonlyArray<Device>) =>
  Effect.forEach(
    Array.from({ length: seconds }),
    () =>
      Effect.andThen(
        TestClock.adjust(1000 - devices.length),
        // Never two at the very same moment, because the server's times have to tell their saves apart.
        Effect.forEach(devices, ({ advance }) =>
          Effect.andThen(advance(1), TestClock.adjust("1 millis")),
        ),
      ),
    { discard: true },
  );

/** Storage that ends with the app, and what the next run then finds. */
export const openMortal = Effect.map(makePretendStorage, (left) => {
  let writes = Infinity;
  const storage: StorageService = {
    ...left,
    write: (changes) => Effect.suspend(() => (writes-- > 0 ? left.write(changes) : Effect.never)),
  };
  return {
    storage,
    left,
    dieAfter: (count: number) => {
      writes = count;
    },
  };
});

/** What a device shows, in short. */
export const shown = (device: Device) => {
  const state = device.state();
  const { status, positionSeconds } = state.player;
  return `${currentItem(state)?.id} ${status} @${positionSeconds}`;
};

/** What the server has of the Queue, in short. */
export const queueOn = (server: Server) => {
  const last = server.queueSaves().at(-1);
  return last && `${last.device}: ${last.tracks[last.index]?.id} @${last.positionSeconds}`;
};
