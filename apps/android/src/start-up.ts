// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { loadText } from "@soundfold/text";
import {
  makeNotices,
  makeSettings,
  startMusicConnection,
  noStorage,
  startPretendCore,
  Storage,
} from "@soundfold/core";
import { makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import { Uniwind } from "uniwind";

import { deviceNetwork } from "./sources/device-network.ts";
import { makeDeviceCredentials } from "./storage/device-credentials.ts";
import { openDeviceStorage } from "./storage/device-storage.ts";

loadText();

/** Lasts as long as the app. */
const app = Scope.makeUnsafe();

/** Decides what the strip above the bottom bar shows. */
export const notices = Effect.runSync(Scope.provide(makeNotices, app));

export const settings = Effect.runSync(makeSettings);
settings.state.subscribe(({ theme }, before) => {
  if (theme !== before.theme) Uniwind.setTheme(theme === "device" ? "system" : theme);
});

/** Ends once the settings are as the listener left them, so that the first screen can follow them. */
export const appOpened = Effect.runPromise(
  Effect.gen(function* () {
    const storage = yield* Effect.orElseSucceed(openDeviceStorage("soundfold.db"), () => noStorage);
    yield* settings.open.pipe(Effect.provideService(Storage, storage));
    const source = yield* makeNavidrome(deviceNetwork);
    return yield* startMusicConnection(source, (address) => new URL(address), {
      device: makeDeviceCredentials("source"),
    });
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

if (process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1") {
  void import("./playback/playback-proof.ts").then(({ initializePlaybackProof }) =>
    Effect.runPromise(
      Effect.catch(initializePlaybackProof, () => Effect.logError("playback-proof-setup-failed")),
    ),
  );
}
