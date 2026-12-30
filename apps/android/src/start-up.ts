// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { bookmarkTitle, loadText } from "@soundfold/text";
import {
  BooksAndShowsSource,
  SpokenOnDevice,
  LastListening,
  makeHome,
  makeNotices,
  makePretendPlayer,
  makeSettings,
  MusicOnDevice,
  MusicSource,
  noStorage,
  Player,
  type RunningMusicLibrary,
  startBooksAndShows,
  startCore,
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
import { AppState } from "react-native";
import { Uniwind } from "uniwind";

import { openDeviceCovers } from "./library/device-covers.ts";
import {
  isDeviceOnline,
  makeAndroidPlayer,
  observeDeviceNetwork,
} from "./playback/android-player.ts";
import { showExtraButtons } from "./playback/extra-buttons.ts";
import { deviceNetwork } from "./sources/device-network.ts";
import { makeDeviceCredentials } from "./storage/device-credentials.ts";
import { openDeviceStorage } from "./storage/device-storage.ts";

/** When the app began to run, by performance.now(). */
export const startedAt = performance.now();

const parse = (address: string) => new URL(address);

loadText();

/** Lasts as long as the app. */
const app = Scope.makeUnsafe();

/** Decides what the strip above the bottom bar shows. */
export const notices = Effect.runSync(Scope.provide(makeNotices, app));

export const settings = Effect.runSync(makeSettings);
settings.state.subscribe(({ theme }, before) => {
  if (theme !== before.theme) Uniwind.setTheme(theme === "device" ? "system" : theme);
});

/** The player, and in development builds also what they look for before they carry on. */
const openPlayer = Effect.fnUntraced(function* (
  library: RunningMusicLibrary,
  refreshEdits: Effect.Effect<void>,
) {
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
  const { player } = yield* makeAndroidPlayer({}, library.favourites, refreshEdits);
  return { player };
});

/** Ends once the settings are as the listener left them, so that the first screen can follow them. */
export const appOpened = Effect.runPromise(
  Effect.gen(function* () {
    const storage = yield* Effect.orElseSucceed(openDeviceStorage("soundfold.db"), () => noStorage);
    yield* settings.open.pipe(Effect.provideService(Storage, storage));
    const navidrome = yield* makeNavidrome(deviceNetwork);
    const audiobookshelf = yield* makeAudiobookshelf(deviceNetwork);
    const persistence = { device: makeDeviceCredentials("source"), localStatus: storage };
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
    const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
      storage,
      openCovers: openDeviceCovers("covers"),
      tell: notices.show,
      clearNotice: notices.clear,
      reportPending: music.reportPending,
    });
    const booksAndShows = yield* startBooksAndShows(audiobookshelf, spoken.state, {
      storage,
      openCovers: openDeviceCovers("book-covers"),
    });
    const run = yield* FiberSet.makeRuntime();
    yield* musicLibrary.setForeground(AppState.currentState === "active");
    let refreshSpokenEdits = Effect.void;
    const refreshEdits = Effect.andThen(
      musicLibrary.refreshEdits,
      Effect.suspend(() => refreshSpokenEdits),
    );
    const { player, lastListening } = yield* openPlayer(musicLibrary, refreshEdits);
    const listening = startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, navidrome),
      Effect.provideService(BooksAndShowsSource, audiobookshelf),
      Effect.provideService(MusicOnDevice, {
        connection: music.state,
        covers: musicLibrary.covers,
        storage,
        settings: settings.state,
        notices,
        ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
      }),
      Effect.provideService(SpokenOnDevice, {
        connection: spoken.state,
        library: booksAndShows,
        refreshProgress: booksAndShows.refresh,
        reportPending: spoken.reportPending,
        storage,
        settings: settings.state,
        notices,
        bookmarkTitle,
      }),
    );
    // Starts with the app and not with a screen, so that a headset can wake it.
    const core = yield* lastListening
      ? Effect.provideService(listening, LastListening, lastListening)
      : listening;
    const spokenEdits = [core.bookmarks, core.upNext].filter((edits) => edits !== undefined);
    refreshSpokenEdits = Effect.forEach(spokenEdits, (edits) => edits.refresh, { discard: true });
    yield* Effect.forEach(spokenEdits, (edits) =>
      edits.setForeground(AppState.currentState === "active"),
    );
    const connectionChanged = () => {
      void run(music.retry);
      void run(spoken.retry);
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const stopNetwork = observeDeviceNetwork(connectionChanged);
        const stopMusic = music.onRecovery(() => {
          void run(musicLibrary.retryLibrary);
          void run(musicLibrary.refreshEdits);
        });
        const stopSpoken = spoken.onRecovery(() => {
          void run(booksAndShows.retryLibraries);
          void run(booksAndShows.refresh);
          void run(refreshSpokenEdits);
          void run(core.commands.booksAndShows.retryProgress);
        });
        return () => {
          stopNetwork();
          stopMusic();
          stopSpoken();
        };
      }),
      (stop) => Effect.sync(stop),
    );
    yield* Effect.acquireRelease(
      Effect.sync(() =>
        AppState.addEventListener("change", (state) => {
          const visible = state === "active";
          // Side by side, so that neither waits for the other.
          void run(musicLibrary.setForeground(visible));
          void run(booksAndShows.setForeground(visible));
          for (const edits of spokenEdits) void run(edits.setForeground(visible));
          if (visible) {
            connectionChanged();
            void run(core.commands.booksAndShows.retryProgress);
          }
        }),
      ),
      (listener) => Effect.sync(() => listener.remove()),
    );
    yield* Effect.acquireRelease(
      Effect.sync(() => showExtraButtons(core.state)),
      (stop) => Effect.sync(stop),
    );
    const libraries = {
      music: musicLibrary,
      books: booksAndShows.books,
      shows: booksAndShows.shows,
    };
    return {
      core,
      libraries,
      home: makeHome(libraries, core.state, { music: music.state, spoken: spoken.state }),
      sources: { music, "books-and-shows": spoken },
    };
  }).pipe(Scope.provide(app)),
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
