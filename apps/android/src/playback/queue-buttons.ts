import { t } from "@lingui/core/macro";
import type { ListeningState, RemoteCommand, RunningCore } from "@soundfold/core";

import { playbackModule } from "./playback-module.ts";

/** What the player is told when one is pressed. */
export const queueButtonCommands: Readonly<Record<string, RemoteCommand>> = {
  "soundfold.shuffle": { type: "shuffle" },
  "soundfold.repeat": { type: "repeat" },
};

const repeatLabels = {
  off: () => t`Repeat the Queue`,
  queue: () => t`Repeat this Track`,
  track: () => t`Turn repeat off`,
};

function showButtons({ queue, shuffled, repeat }: ListeningState) {
  playbackModule().showButtons(
    queue
      ? [
          {
            action: "soundfold.shuffle",
            icon: shuffled ? "shuffle-on" : "shuffle-off",
            label: shuffled ? t`Turn shuffle off` : t`Shuffle the Queue`,
          },
          { action: "soundfold.repeat", icon: `repeat-${repeat}`, label: repeatLabels[repeat]() },
        ]
      : [],
  );
}

/** Keeps shuffle and repeat on the notification, and in a car, as they are in the Queue. */
export function showQueueButtons({ getState, subscribe }: RunningCore["state"]) {
  showButtons(getState());
  return subscribe((state, before) => {
    const isSame =
      state.shuffled === before.shuffled &&
      state.repeat === before.repeat &&
      !state.queue === !before.queue;
    if (!isSame) showButtons(state);
  });
}
