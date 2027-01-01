import { checkPlayer, checkSpokenAudio, finishItem, type PlaybackMedia } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { makeAndroidPlayer } from "./android-player.ts";
import { checkTone } from "./check-tone.ts";

/** With real sound from a file that the build adds. */
const media = (): PlaybackMedia => ({
  files: [
    {
      url: Redacted.make(`asset:///${checkTone.folder}/${checkTone.file}`),
      durationSeconds: checkTone.seconds,
    },
  ],
});

/** What every Player must do. */
export const checkAndroidPlayer = Effect.gen(function* () {
  const { player, press } = yield* makeAndroidPlayer({});
  yield* checkPlayer(player, {
    media,
    finishItem: finishItem(player),
    press: (command) => Effect.sync(() => press(command)),
  });
}).pipe(Effect.scoped);

/** What every Player must do with a Book of several files. */
export const checkAndroidBook = Effect.gen(function* () {
  const { player } = yield* makeAndroidPlayer({});
  yield* checkSpokenAudio(player, { media, finishItem: finishItem(player) });
}).pipe(Effect.scoped);
