import { requireNativeModule } from "expo";

/** Named after the speed that they show. The last one is for any other. */
export type SpeedIcon = "speed-1" | "speed-1.2" | "speed-1.5" | "speed-1.8" | "speed-2" | "speed";

export interface ExtraButton {
  readonly action: string;
  readonly icon:
    | "shuffle-on"
    | "shuffle-off"
    | "repeat-off"
    | "repeat-queue"
    | "repeat-track"
    | "previous-chapter"
    | "next-chapter"
    | "bookmark"
    | SpeedIcon;
  readonly label: string;
}

/** Our own Kotlin, in modules/soundfold-playback. */
interface PlaybackModule {
  /** Call it before setting up the player. */
  readonly install: () => void;
  /** Hears which of our own buttons was pressed. */
  readonly addListener: (
    event: "onPlaybackCommand",
    listener: (event: { readonly action: string }) => void,
  ) => { readonly remove: () => void };
  /** The buttons beside the main ones, on the notification and in a car. */
  readonly showButtons: (buttons: ReadonlyArray<ExtraButton>) => void;
  /** A null position means the end of the Media3 item. A null ID disarms it. */
  readonly sleepAt: (mediaId: string | null, positionMs: number | null, token: number) => void;
  readonly sleepBoundaryFired: () => number | null;
}

export const playbackModule = () =>
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  requireNativeModule<PlaybackModule>("SoundfoldPlayback");
