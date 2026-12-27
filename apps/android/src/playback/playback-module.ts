import { requireNativeModule } from "expo";

type ButtonIcon = "shuffle-on" | "shuffle-off" | "repeat-off" | "repeat-queue" | "repeat-track";

/** Our own Kotlin, in modules/soundfold-playback. */
interface PlaybackModule {
  /** Call it before setting up the player. */
  readonly install: () => void;
  /** Hears which of our own buttons was pressed. */
  readonly addListener: (
    event: "onPlaybackCommand",
    listener: (event: { readonly action: string }) => void,
  ) => { readonly remove: () => void };
  /** The buttons beside previous, play and next, on the notification and in a car. */
  readonly showButtons: (
    buttons: ReadonlyArray<{
      readonly action: string;
      readonly icon: ButtonIcon;
      readonly label: string;
    }>,
  ) => void;
}

export const playbackModule = () =>
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  requireNativeModule<PlaybackModule>("SoundfoldPlayback");
