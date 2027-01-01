import {
  checkPlayer,
  checkSpokenAudio,
  ContractViolation,
  finishItem,
  type PlaybackMedia,
  type PlayerFailure,
  type RemoteCommand,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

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
  kind: "music" | "spoken",
): Effect.Effect<void, ContractViolation | PlayerFailure> =>
  Effect.gen(function* () {
    const press = catchButtons();
    const player = yield* makeWebPlayer;
    const fixture = {
      media: (id: string): PlaybackMedia => ({
        files: [
          {
            url: Redacted.make(`${server}/${id}.${type}`),
            durationSeconds: 60,
            contentType: `audio/${type}`,
          },
        ],
      }),
      finishItem: finishItem(player),
      press,
    };
    yield* kind === "music" ? checkPlayer(player, fixture) : checkSpokenAudio(player, fixture);
  }).pipe(Effect.scoped);
