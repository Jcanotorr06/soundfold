import { checkPlayer, type PlayerSnapshot } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";

import { makeAndroidPlayer } from "./android-player.ts";
import { proofMedia } from "./proof-media.ts";

const hasMovedOn = (before: PlayerSnapshot, now: PlayerSnapshot) =>
  now.status === "ended" ||
  now.status === "failed" ||
  (now.item !== before.item && now.status === "playing" && now.positionSeconds > 0);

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
    // Plays the last moment, so that the player itself has to get to the next one.
    finishItem: Effect.gen(function* () {
      const events = yield* player.observe;
      const before = yield* player.snapshot;
      yield* Effect.orDie(player.seek((before.item?.durationSeconds ?? 0) - 0.5));
      yield* events.pipe(
        Stream.takeUntil((event) => event.type === "state" && hasMovedOn(before, event.state)),
        Stream.runDrain,
      );
    }).pipe(Effect.scoped),
    press: (command) => Effect.sync(() => press(command)),
  });
}).pipe(Effect.scoped);
