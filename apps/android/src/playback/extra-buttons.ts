import { t } from "@lingui/core/macro";
import type { ListeningState, RemoteCommand, RunningCore } from "@soundfold/core";
import { speedText } from "@soundfold/text";

import { type ExtraButton, playbackModule, type SpeedIcon } from "./playback-module.ts";

/** What the player is told when one is pressed. */
export const extraButtonCommands: Readonly<Record<string, RemoteCommand>> = {
  "soundfold.shuffle": { type: "shuffle" },
  "soundfold.repeat": { type: "repeat" },
  "soundfold.speed": { type: "change-speed" },
  "soundfold.previous-chapter": { type: "previous-chapter" },
  "soundfold.next-chapter": { type: "next-chapter" },
  "soundfold.bookmark": { type: "bookmark" },
};

const repeatLabels = {
  off: () => t`Repeat the Queue`,
  queue: () => t`Repeat this Track`,
  track: () => t`Turn repeat off`,
};

/** Android has a picture of these speeds only. */
const speedIcons: Readonly<Record<number, SpeedIcon>> = {
  1: "speed-1",
  1.2: "speed-1.2",
  1.5: "speed-1.5",
  1.8: "speed-1.8",
  2: "speed-2",
};

/** Those beside the main ones, the most important first. docs/android-auto.md#playing */
function buttonsFor({
  queue,
  shuffled,
  repeat,
  book,
  episode,
  player: { speed },
}: ListeningState): ReadonlyArray<ExtraButton> {
  if (book ?? episode) {
    const now = speedText(speed);
    return [
      { action: "soundfold.speed", icon: speedIcons[speed] ?? "speed", label: t`Speed, ${now}` },
      ...(book
        ? [{ action: "soundfold.bookmark", icon: "bookmark", label: t`Add bookmark` } as const]
        : []),
      ...(book && book.chapters.length > 0
        ? ([
            {
              action: "soundfold.previous-chapter",
              icon: "previous-chapter",
              label: t`Previous Chapter`,
            },
            { action: "soundfold.next-chapter", icon: "next-chapter", label: t`Next Chapter` },
          ] as const)
        : []),
    ];
  }
  if (!queue) return [];
  return [
    {
      action: "soundfold.shuffle",
      icon: shuffled ? "shuffle-on" : "shuffle-off",
      label: shuffled ? t`Turn shuffle off` : t`Shuffle the Queue`,
    },
    { action: "soundfold.repeat", icon: `repeat-${repeat}`, label: repeatLabels[repeat]() },
  ];
}

/** Keeps them on the notification, and in a car, as they are in what is played. */
export function showExtraButtons({ getState, subscribe }: RunningCore["state"]) {
  playbackModule().showButtons(buttonsFor(getState()));
  return subscribe((state, before) => {
    const isSame =
      state.shuffled === before.shuffled &&
      state.repeat === before.repeat &&
      !state.queue === !before.queue &&
      state.book === before.book &&
      !state.episode === !before.episode &&
      state.player.speed === before.player.speed;
    if (!isSame) playbackModule().showButtons(buttonsFor(state));
  });
}
