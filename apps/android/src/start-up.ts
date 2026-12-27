// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { loadText } from "@soundfold/text";
import {
  LastListening,
  makeNotices,
  makePretendPlayer,
  makeSettings,
  MusicOnDevice,
  MusicSource,
  noStorage,
  Player,
  type RunningMusicLibrary,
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
import { makeAndroidPlayer } from "./playback/android-player.ts";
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
const openPlayer = Effect.fnUntraced(function* (library: RunningMusicLibrary) {
  // These checks set up Android's one player themselves.
  if (
    process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1" ||
    process.env.EXPO_PUBLIC_CORE_CHECKS === "1"
  ) {
    return { player: yield* makePretendPlayer.pipe(Effect.map((pretend) => pretend.player)) };
  }
  if (process.env.EXPO_PUBLIC_PLAYER_DEVELOPMENT === "1") {
    const { developmentCar, findPlace } = yield* Effect.promise(
      () => import("./playback/player-development.ts"),
    );
    const { player } = yield* makeAndroidPlayer(developmentCar);
    return { player, lastListening: { find: findPlace(library) } };
  }
  const { player } = yield* makeAndroidPlayer({}, library.favourites, library.plays?.refresh);
  return { player };
});

/** Ends once the settings are as the listener left them, so that the first screen can follow them. */
export const appOpened = Effect.runPromise(
  Effect.gen(function* () {
    const storage = yield* Effect.orElseSucceed(openDeviceStorage("soundfold.db"), () => noStorage);
    yield* settings.open.pipe(Effect.provideService(Storage, storage));
    const navidrome = yield* makeNavidrome(deviceNetwork);
    const audiobookshelf = yield* makeAudiobookshelf(deviceNetwork);
    const persistence = { device: makeDeviceCredentials("source") };
    const music = yield* startSourceConnection("music", navidrome, parse, persistence);
    const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
      storage,
      openCovers: openDeviceCovers,
      tell: notices.show,
    });
    const favourites = musicLibrary.favourites;
    if (favourites) {
      const run = yield* FiberSet.makeRuntime();
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          AppState.addEventListener(
            "change",
            (state) =>
              void run(
                favourites
                  .setForeground(state === "active")
                  .pipe(
                    Effect.andThen(
                      state === "active"
                        ? (musicLibrary.plays?.refresh ?? Effect.void)
                        : Effect.void,
                    ),
                  ),
              ),
          ),
        ),
        (listener) => Effect.sync(() => listener.remove()),
      );
      yield* favourites.setForeground(AppState.currentState === "active");
    }
    const { player, lastListening } = yield* openPlayer(musicLibrary);
    const listening = startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, navidrome),
      Effect.provideService(MusicOnDevice, {
        connection: music.state,
        covers: musicLibrary.covers,
        storage,
        ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
      }),
    );
    return {
      // Starts with the app and not with a screen, so that a headset can wake it.
      core: yield* lastListening
        ? Effect.provideService(listening, LastListening, lastListening)
        : listening,
      musicLibrary,
      sources: {
        music,
        "books-and-shows": yield* startSourceConnection(
          "books-and-shows",
          audiobookshelf,
          parse,
          persistence,
        ),
      },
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

if (process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1") {
  void import("./playback/playback-proof.ts").then(({ initializePlaybackProof }) =>
    Effect.runPromise(
      Effect.catch(initializePlaybackProof, () => Effect.logError("playback-proof-setup-failed")),
    ),
  );
}
