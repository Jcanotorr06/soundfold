import { checkPlayer, finishItem } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import { makeAndroidPlayer } from "./android-player.ts";
import { proofMedia } from "./proof-media.ts";

/** What every Player must do, with real sound from a file that the build adds. */
export const checkAndroidPlayer = Effect.gen(function* () {
  const { player, press } = yield* makeAndroidPlayer({});
  yield* checkPlayer(player, {
    media: () => ({
      files: [
        {
          url: Redacted.make(`asset:///playback-proof/${proofMedia.check.file}`),
          durationSeconds: proofMedia.check.seconds,
        },
      ],
    }),
    finishItem: finishItem(player),
    press: (command) => Effect.sync(() => press(command)),
  });
}).pipe(Effect.scoped);
