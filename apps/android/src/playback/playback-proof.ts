import { t } from "@lingui/core/macro";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { requireNativeModule } from "expo";
import {
  configureBrowser,
  getRate,
  pause,
  play,
  seekTo,
  setQueue,
  setRate,
  setupPlayer,
  type Track,
  useActiveTrack,
  usePlayback,
  useProgress,
} from "react-native-audio-browser";
import { proofMedia } from "./proof-media.ts";

type PlaybackModule = {
  install: () => void;
  addListener: (event: "onPlaybackCommand", callback: (event: { action: string }) => void) => void;
};

// Plays a Book of two files as one, and shows the speed button in the car. Music has the real player.

export class PlaybackProofUnavailable extends Data.TaggedError("playback-proof-unavailable")<{
  readonly cause: unknown;
}> {}

const address = (file: string) => `asset:///playback-proof/${file}`;

function makeBook(): Track {
  const parts = proofMedia.book.map(({ file, seconds }) => ({
    src: address(file),
    durationMs: seconds * 1000,
  }));
  return {
    id: "proof-book",
    src: address(proofMedia.book[0].file),
    title: t`Two-file Book`,
    duration: parts.reduce((total, part) => total + part.durationMs, 0) / 1000,
    request: {
      headers: {
        "x-soundfold-book-parts": JSON.stringify(parts),
        "x-soundfold-speed-label": t`Playback speed`,
      },
    },
  };
}

function playItem(track: Track) {
  setRate(1);
  setQueue([track]);
  play();
}

async function setup() {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  const native = requireNativeModule<PlaybackModule>("SoundfoldPlayback");
  native.install();
  const book = makeBook();
  const path = "/playback-proof";
  const title = t`Playback proof`;
  configureBrowser({
    tabs: [{ title, path }],
    routes: { [path]: async () => ({ path, title, children: [book] }) },
    androidControllerOfflineError: false,
    handleTrackLoad: async ({ track }) => playItem(track),
  });
  await setupPlayer({
    progressUpdateEventInterval: 0.25,
  });
  // Setup owns this subscription for the lifetime of the app's JavaScript runtime.
  native.addListener("onPlaybackCommand", ({ action }) => {
    if (action === "soundfold.speed") setRate(getRate() === 1 ? 1.5 : 1);
  });
  return book;
}

let ready: ReturnType<typeof setup> | undefined;
const prepare = Effect.tryPromise({
  try: () => {
    ready ??= setup().catch((cause: unknown) => {
      ready = undefined;
      throw cause;
    });
    return ready;
  },
  catch: (cause) => new PlaybackProofUnavailable({ cause }),
});

export const initializePlaybackProof = Effect.asVoid(prepare);

export function usePlaybackProof() {
  const track = useActiveTrack();
  const { state } = usePlayback();
  const { position, duration } = useProgress();
  return {
    title: track?.title,
    isPlaying: state === "playing",
    position,
    duration,
  };
}

export const proofCommands = {
  play: Effect.map(prepare, playItem).pipe(Effect.withSpan("playback-proof.play")),
  seek: Effect.map(prepare, () => seekTo(35)).pipe(Effect.withSpan("playback-proof.seek")),
  pause: Effect.map(prepare, () => pause()).pipe(Effect.withSpan("playback-proof.pause")),
};
