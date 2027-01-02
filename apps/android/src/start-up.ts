// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { bookmarkTitle, loadText } from "@soundfold/text";
import {
  accountWords,
  BooksAndShowsSource,
  deviceNameOf,
  SpokenOnDevice,
  followGoneDownloads,
  followSourceRetries,
  LastListening,
  makeDiagnostics,
  makeHome,
  makeNotices,
  makePretendPlayer,
  makeRefresh,
  makeSearch,
  makeSettings,
  MusicOnDevice,
  MusicSource,
  noStorage,
  Player,
  removeDownloadedFiles,
  type RunningMusicLibrary,
  type SourceKind,
  startAutomaticDownloads,
  startBooksAndShows,
  startCore,
  startDownloads,
  startMusicLibrary,
  startPretendCore,
  startSourceConnection,
  Storage,
} from "@soundfold/core";
import { makeAudiobookshelf, makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FiberSet from "effect/FiberSet";
import * as Scope from "effect/Scope";
import { AppState, Platform } from "react-native";
import { Uniwind } from "uniwind";

import { askToShowDownloads, makeAndroidDownloader } from "./downloads/android-downloader.ts";
import { defineEpisodeChecks, planEpisodeChecks } from "./downloads/episode-checks.ts";
import { openDeviceCovers, removeDeviceCovers } from "./library/device-covers.ts";
import {
  isDeviceOnline,
  makeAndroidPlayer,
  observeDeviceNetwork,
} from "./playback/android-player.ts";
import { showExtraButtons } from "./playback/extra-buttons.ts";
import { SEARCH_TURN_MILLIS } from "./search/use-search.ts";
import { deviceNetwork } from "./sources/device-network.ts";
import { makeDeviceCredentials } from "./storage/device-credentials.ts";
import { openDeviceStorage } from "./storage/device-storage.ts";

/** When the app began to run, by performance.now(). */
export const startedAt = performance.now();

const parse = (address: string) => new URL(address);

loadText();

/** Lasts as long as the app. */
const app = Scope.makeUnsafe();

/** Keeps what goes wrong, for Settings → Diagnostics. */
export const diagnostics = Effect.runSync(makeDiagnostics);

/** Decides what the strip above the bottom bar shows. */
export const notices = Effect.runSync(Scope.provide(makeNotices, app));

export const settings = Effect.runSync(makeSettings);
settings.state.subscribe(({ theme }, before) => {
  if (theme !== before.theme) Uniwind.setTheme(theme === "device" ? "system" : theme);
});

/** What this device is called until the listener names it, such as "Pixel 9". */
export const defaultDeviceName = Platform.OS === "android" ? Platform.constants.Model : Platform.OS;

/** The player, and in development builds also what they look for before they carry on. */
const openPlayer = Effect.fnUntraced(function* (library: RunningMusicLibrary) {
  // These checks set up Android's one player themselves.
  if (process.env.EXPO_PUBLIC_CORE_CHECKS === "1") {
    return { player: yield* makePretendPlayer.pipe(Effect.map((pretend) => pretend.player)) };
  }
  if (process.env.EXPO_PUBLIC_PLAYER_DEVELOPMENT === "1") {
    const { developmentCar, findPlace } = yield* Effect.promise(
      () => import("./playback/player-development.ts"),
    );
    const { player } = yield* makeAndroidPlayer(developmentCar);
    return { player, lastListening: { find: findPlace(library) } };
  }
  const { player } = yield* makeAndroidPlayer({}, library.favourites);
  return { player };
});

/** Ends once the settings are as the listener left them, so that the first screen can follow them. */
export const appOpened = Effect.runPromise(
  Effect.gen(function* () {
    const storage = yield* Effect.orElseSucceed(
      openDeviceStorage("soundfold.db", notices.show({ type: "saved-data-damaged" })),
      () => noStorage,
    );
    yield* settings.open.pipe(Effect.provideService(Storage, storage));
    const navidrome = yield* makeNavidrome(deviceNetwork);
    const audiobookshelf = yield* makeAudiobookshelf(deviceNetwork);
    // The measurements move files of their own, and only one can say what Android keeps the app running for.
    const downloader =
      process.env.EXPO_PUBLIC_DOWNLOADS_DEVELOPMENT === "1"
        ? undefined
        : yield* makeAndroidDownloader;
    const persistence = {
      device: makeDeviceCredentials("source"),
      localStatus: storage,
      removeRest: (kind: SourceKind, isRemoved: () => boolean) =>
        Effect.all(
          [
            removeDeviceCovers(kind),
            downloader ? removeDownloadedFiles(downloader, kind) : Effect.void,
            diagnostics.forgetSource(kind, isRemoved),
          ],
          { discard: true },
        ),
    };
    const music = yield* startSourceConnection(
      "music",
      navidrome,
      parse,
      persistence,
      isDeviceOnline,
    );
    const spoken = yield* startSourceConnection(
      "books-and-shows",
      audiobookshelf,
      parse,
      persistence,
      isDeviceOnline,
    );
    yield* diagnostics.open(storage, () => [
      ...accountWords([music.state, spoken.state]),
      deviceNameOf(settings.state.getState(), defaultDeviceName),
    ]);
    const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
      storage: music.storage,
      openCovers: openDeviceCovers("music"),
      tell: notices.show,
      clearNotice: notices.clear,
      reportPending: music.reportPending,
      reportProblem: music.reportLibraryProblem,
      settings: settings.state,
    });
    // Right away, because a library is read only once the app is seen.
    const startedVisible = AppState.currentState === "active";
    yield* musicLibrary.setForeground(startedVisible);
    const booksAndShows = yield* startBooksAndShows(audiobookshelf, spoken.state, {
      storage: spoken.storage,
      openCovers: openDeviceCovers("books-and-shows"),
      reportProblem: spoken.reportLibraryProblem,
      settings: settings.state,
    });
    yield* booksAndShows.setForeground(startedVisible);
    const run = yield* FiberSet.makeRuntime();
    yield* diagnostics.setForeground(AppState.currentState === "active");
    const { player, lastListening } = yield* openPlayer(musicLibrary);
    const downloads = !downloader
      ? undefined
      : yield* startDownloads(
          {
            storage,
            music: { source: navidrome, connection: music.state, storage: music.storage },
            spoken: {
              source: audiobookshelf,
              connection: spoken.state,
              storage: spoken.storage,
            },
          },
          downloader,
          player.capabilities,
          settings.state,
          {
            tell: notices.show,
            clearNotice: notices.clear,
            titleOf: ({ kind, id }) => {
              switch (kind) {
                case "track":
                  return musicLibrary.track(id)?.title;
                case "album":
                  return musicLibrary.album(id)?.album.title;
                case "playlist":
                  return musicLibrary.playlist(id)?.title;
                case "book":
                  return booksAndShows.books.book(id)?.title;
                case "episode":
                  return booksAndShows.shows.episode(id)?.title;
              }
            },
            askPermission: askToShowDownloads,
          },
        );
    const downloaded = downloads && {
      music: yield* musicLibrary.onlyDownloaded(downloads),
      books: yield* booksAndShows.books.onlyDownloaded(downloads),
      shows: yield* booksAndShows.shows.onlyDownloaded(downloads),
    };
    const listening = startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, navidrome),
      Effect.provideService(BooksAndShowsSource, audiobookshelf),
      Effect.provideService(MusicOnDevice, {
        connection: music.state,
        covers: musicLibrary.covers,
        storage: music.storage,
        settings: settings.state,
        notices,
        deviceName: () => deviceNameOf(settings.state.getState(), defaultDeviceName),
        ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
        removedTracks: musicLibrary.removedTracks,
        ...(downloads && { downloads }),
      }),
      Effect.provideService(SpokenOnDevice, {
        connection: spoken.state,
        library: booksAndShows,
        refreshProgress: booksAndShows.refresh,
        reportPending: spoken.reportPending,
        storage: spoken.storage,
        settings: settings.state,
        notices,
        bookmarkTitle,
        ...(downloads && { downloads }),
      }),
    );
    // Starts with the app and not with a screen, so that a headset can wake it.
    const core = yield* lastListening
      ? Effect.provideService(listening, LastListening, lastListening)
      : listening;
    const automatic =
      downloads &&
      (yield* startAutomaticDownloads(
        downloads,
        booksAndShows,
        core.state,
        spoken,
        planEpisodeChecks,
      ));
    if (downloads)
      yield* followGoneDownloads(downloads, { music: musicLibrary, ...booksAndShows }, core.state);
    yield* diagnostics.followPlaying(core.state);
    const spokenEdits = [core.bookmarks, core.upNext].filter((edits) => edits !== undefined);
    const sources = { music, "books-and-shows": spoken };
    yield* followSourceRetries(sources, musicLibrary, booksAndShows, core);
    yield* Effect.forEach(spokenEdits, (edits) =>
      edits.setForeground(AppState.currentState === "active"),
    );
    const connectionChanged = () => {
      void run(music.checkAgain);
      void run(spoken.checkAgain);
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => observeDeviceNetwork(connectionChanged)),
      (stop) => Effect.sync(stop),
    );
    const visibleChanged = (visible: boolean) => {
      // Side by side, so that neither waits for the other.
      void run(diagnostics.setForeground(visible));
      void run(musicLibrary.setForeground(visible));
      if (downloads) void run(downloads.setForeground(visible));
      void run(booksAndShows.setForeground(visible));
      for (const edits of spokenEdits) void run(edits.setForeground(visible));
      if (!visible) return;
      connectionChanged();
      void run(core.lookElsewhere);
    };
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        AppState.addEventListener("change", (state) => visibleChanged(state === "active")),
      ),
      (listener) => Effect.sync(() => listener.remove()),
    );
    // The app may have been opened or left while it started, before anything listened for that.
    yield* diagnostics.setForeground(AppState.currentState === "active");
    if ((AppState.currentState === "active") !== startedVisible) visibleChanged(!startedVisible);
    yield* Effect.acquireRelease(
      Effect.sync(() => showExtraButtons(core.state)),
      (stop) => Effect.sync(stop),
    );
    const libraries = {
      music: musicLibrary,
      books: booksAndShows.books,
      shows: booksAndShows.shows,
    };
    const connections = { music: music.state, spoken: spoken.state };
    return {
      core,
      checkNewEpisodes: automatic?.checkNewEpisodes ?? Effect.void,
      // Expo ends only an app that it started itself, which is without a screen.
      untilUnused: startedVisible || !automatic ? Effect.void : automatic.untilUnused,
      downloads,
      downloaded,
      libraries,
      refresh: makeRefresh(musicLibrary, booksAndShows, core),
      home: makeHome(libraries, core.state, connections),
      search: yield* makeSearch(libraries, connections, SEARCH_TURN_MILLIS),
      sources,
    };
  }).pipe(Scope.provide(app), diagnostics.record),
);

// Here, because Android can start the app for nothing but this.
defineEpisodeChecks(
  async () => {
    const { checkNewEpisodes } = await appOpened;
    await Effect.runPromise(diagnostics.record(checkNewEpisodes));
  },
  async () => {
    const { untilUnused } = await appOpened;
    await Effect.runPromise(untilUnused);
  },
);

function startDevelopmentCore() {
  const scope = Scope.makeUnsafe();
  return Effect.runPromise(
    Scope.provide(startPretendCore, scope).pipe(
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
      Effect.result,
    ),
  );
}

export const developmentCore = __DEV__ ? startDevelopmentCore() : undefined;

if (process.env.EXPO_PUBLIC_LIBRARY_MEASUREMENTS === "1") {
  void import("./library/library-measurements.tsx").then(({ watchLibrary }) => watchLibrary());
}

if (process.env.EXPO_PUBLIC_DOWNLOADS_DEVELOPMENT === "1") {
  void import("./downloads/downloads-development.ts").then(({ moveDevelopmentFiles }) =>
    Effect.runPromise(moveDevelopmentFiles),
  );
}
