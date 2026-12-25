// Hermes has no Intl.Locale or Intl.PluralRules, which Lingui's plurals need. The ordinary "polyfill"
// files first check what is missing, and that check slows every start.
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-pluralrules/polyfill-force.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import { loadText } from "@soundfold/text";
import * as Effect from "effect/Effect";

loadText();

if (process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1") {
  void import("./playback/playback-proof.ts").then(({ initializePlaybackProof }) =>
    Effect.runPromise(
      Effect.catch(initializePlaybackProof, () => Effect.logError("playback-proof-setup-failed")),
    ),
  );
}
