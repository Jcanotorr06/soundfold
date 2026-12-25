import { t } from "@lingui/core/macro";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import { requireNativeModule } from "expo";
import {
  configureBrowser,
  getActiveTrack,
  getProgress,
  getRate,
  handleRemotePlay,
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
type ProofItem = "plain" | "replayGain" | "book" | "network";
type GaplessFormat = "flac" | "mp3" | "opus" | "m4a";

export class PlaybackProofUnavailable extends Data.TaggedError("playback-proof-unavailable")<{
  readonly cause: unknown;
}> {}

const asset = (file: string) => `asset:///playback-proof/${file}`;
const fixtureServer = "http://localhost:8100";

function fixtures(): Record<ProofItem, Track> {
  const track = { src: asset(proofMedia.track.file), duration: proofMedia.track.seconds };
  const parts = proofMedia.book.map(({ file, seconds }) => ({
    src: asset(file),
    durationMs: seconds * 1000,
  }));
  const gain = Math.min(-12, 20 * Math.log10(32_767 / proofMedia.peakSample));
  return {
    network: {
      id: "proof-network",
      src: `${fixtureServer}/retry.wav`,
      title: t`Network test Track`,
    },
    plain: { ...track, id: "proof-plain", title: t`Generated Track` },
    replayGain: {
      ...track,
      id: "proof-gain",
      title: t`Generated Track with ReplayGain`,
      request: { headers: { "x-soundfold-gain-db": String(gain) } },
    },
    book: {
      id: "proof-book",
      src: asset(proofMedia.book[0].file),
      title: t`Two-file Book`,
      duration: parts.reduce((total, part) => total + part.durationMs, 0) / 1000,
      request: {
        headers: {
          "x-soundfold-book-parts": JSON.stringify(parts),
          "x-soundfold-speed-label": t`Playback speed`,
        },
      },
    },
  };
}

function playItems(tracks: Track[]) {
  setRate(1);
  setQueue(tracks);
  play();
}

async function checkMockPlace(book: Track) {
  const request = new AbortController();
  const deadline = setTimeout(() => request.abort(), 2000);
  try {
    // The loopback fixture returns a made-up newer Place only when armed by the test.
    const response = await fetch(`${fixtureServer}/place`, { signal: request.signal });
    if (response.status !== 200) return;
    const seconds = Number(await response.text());
    const { position } = getProgress();
    if (getActiveTrack()?.id === book.id && seconds > position && seconds < (book.duration ?? 0)) {
      // The cold session can already have the stored first file prepared.
      // Replace it with the complete Book at the resolved Place before playing.
      setQueue([book], 0, seconds);
    }
  } catch {
    // The proof Book is still playable without the optional loopback fixture.
  } finally {
    clearTimeout(deadline);
  }
}

async function setup() {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is the Kotlin module's registered name.
  const native = requireNativeModule<PlaybackModule>("SoundfoldPlayback");
  native.install();
  const demo = fixtures();
  const path = "/playback-proof";
  const title = t`Playback proof`;
  let firstRemotePlay = true;
  handleRemotePlay(() => {
    const coldBook = firstRemotePlay && getActiveTrack()?.id === "proof-book";
    firstRemotePlay = false;
    if (coldBook) void checkMockPlace(demo.book).then(play);
    else play();
  });
  configureBrowser({
    tabs: [{ title, path }],
    routes: { [path]: async () => ({ path, title, children: Object.values(demo) }) },
    androidControllerOfflineError: false,
    handleTrackLoad: async ({ track }) => playItems([track]),
  });
  await setupPlayer({
    progressUpdateEventInterval: 0.25,
    retry: { firstConnectMaxRetryDurationMs: 12_000, maxRetryDurationMs: 120_000 },
    nowPlaying: ({ error }) =>
      error ? { artist: error.retrying ? t`Reconnecting…` : t`Try again` } : undefined,
  });
  // Setup owns this subscription for the lifetime of the app's JavaScript runtime.
  native.addListener("onPlaybackCommand", ({ action }) => {
    if (action === "soundfold.speed") setRate(getRate() === 1 ? 1.5 : 1);
  });
  return demo;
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
  const { state, error } = usePlayback();
  const { position, duration } = useProgress();
  return {
    title: track?.title,
    isBook: track?.id === "proof-book",
    isPlaying: state === "playing",
    reconnecting: error?.retrying === true,
    failed: error?.retrying !== true && (state === "error" || error !== undefined),
    position,
    duration,
  };
}

export const proofCommands = {
  play: (item: ProofItem) =>
    Effect.map(prepare, (demo) => playItems([demo[item]])).pipe(
      Effect.withSpan("playback-proof.play"),
    ),
  playGapless: (format: GaplessFormat) =>
    Effect.map(prepare, () =>
      playItems(
        [1, 2, 3].map((index) => ({
          id: `proof-gap-${format}-${index}`,
          src: `${fixtureServer}/gap-${index}.${format}`,
          title: t`Gapless Track ${index}`,
        })),
      ),
    ).pipe(Effect.withSpan("playback-proof.gapless")),
  retry: Effect.map(prepare, () => play()).pipe(Effect.withSpan("playback-proof.retry")),
  seekIntoBook: Effect.map(prepare, () => seekTo(35)).pipe(Effect.withSpan("playback-proof.seek")),
  pause: Effect.map(prepare, () => pause()).pipe(Effect.withSpan("playback-proof.pause")),
};
