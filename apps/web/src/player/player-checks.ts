import {
  checkPlayer,
  ContractViolation,
  type PlayerFailure,
  type RemoteCommand,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";

import { makeWebPlayer } from "./web-player.ts";

/** Presses the buttons that the player gave the browser, as a headset does. */
function catchButtons() {
  const buttons = new Map<string, MediaSessionActionHandler>();
  const { mediaSession } = navigator;
  const register = mediaSession.setActionHandler.bind(mediaSession);
  mediaSession.setActionHandler = (action, handler) => {
    if (handler) buttons.set(action, handler);
    register(action, handler);
  };
  return (command: RemoteCommand) =>
    Effect.sync(() => {
      const action = command.type === "play" ? "play" : "pause";
      buttons.get(action)?.({ action });
    });
}

/** What every Player must do, with real sound from a server that has first.flac and so on. */
export const checkWebPlayer = (
  server: string,
  type: "flac" | "wav",
): Effect.Effect<void, ContractViolation | PlayerFailure> =>
  Effect.gen(function* () {
    const press = catchButtons();
    const player = yield* makeWebPlayer;
    yield* checkPlayer(player, {
      media: (id) => ({
        files: [
          {
            url: Redacted.make(`${server}/${id}.${type}`),
            durationSeconds: 60,
            contentType: `audio/${type}`,
          },
        ],
      }),
      // Plays the last moment, so that the player itself has to get to the next one.
      finishItem: Effect.gen(function* () {
        const events = yield* player.observe;
        const before = yield* player.snapshot;
        yield* Effect.orDie(player.seek((before.item?.durationSeconds ?? 0) - 0.5));
        yield* events.pipe(
          Stream.filter((event) => event.type === "state"),
          Stream.takeUntil(
            ({ state }) =>
              state.status === "ended" ||
              state.status === "failed" ||
              (state.item !== before.item &&
                state.status === "playing" &&
                state.positionSeconds > 0),
          ),
          Stream.runDrain,
        );
      }).pipe(Effect.scoped),
      press,
    });
  }).pipe(Effect.scoped);
