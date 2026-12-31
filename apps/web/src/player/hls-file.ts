import {
  audioReplyFailure,
  type PlaybackFile,
  type PlayerFailure,
  silenceLimits,
} from "@soundfold/core";
import * as Redacted from "effect/Redacted";

import { failure } from "./media-file.ts";

/** How often it asks again for a piece that the server hasn't converted yet. */
const AGAIN = 500;
const MOST_TRIES = 120;
/** How much of it to load ahead. */
const AHEAD_SECONDS = 60;

/**
 * Plays a conversion, which Audiobookshelf sends in pieces of a few seconds and makes while they are
 * played. A piece that isn't there yet is a 404, and asking for it makes the server go on from there.
 */
export async function openHlsFile(
  element: HTMLAudioElement,
  file: PlaybackFile,
  from: number,
  signal: AbortSignal,
  on: {
    /** The server answered, even if only to say that a piece isn't ready. */
    readonly reply: () => void;
    /** It can't go on, after it was ready. */
    readonly broken: (error: PlayerFailure) => void;
  },
): Promise<{ readonly close: () => void } | undefined> {
  // Few Books need it, and it is larger than the rest of the player.
  const { default: Hls } = await import("hls.js/light");
  signal.throwIfAborted();
  // Safari on a phone plays these by itself.
  if (!Hls.isSupported()) return undefined;
  const { default: usual } = Hls.DefaultConfig.fragLoadPolicy;
  const hls = new Hls({
    startPosition: from,
    maxBufferLength: AHEAD_SECONDS,
    enableWorker: false,
    fragLoadPolicy: {
      default: {
        ...usual,
        maxTimeToFirstByteMs: silenceLimits.server,
        errorRetry: {
          maxNumRetry: MOST_TRIES,
          retryDelayMs: AGAIN,
          maxRetryDelayMs: AGAIN,
          shouldRetry: (_limits, tries, _isTimeout, reply) =>
            tries < (reply?.code === 404 ? MOST_TRIES : 3),
        },
      },
    },
  });
  const ready = Promise.withResolvers<void>();
  let isReady = false;
  const onCanPlay = () => {
    isReady = true;
    ready.resolve();
  };
  const onAbort = () => ready.reject(signal.reason);
  element.addEventListener("canplay", onCanPlay, { once: true });
  signal.addEventListener("abort", onAbort, { once: true });
  hls.on(Hls.Events.FRAG_LOADED, on.reply);
  hls.on(Hls.Events.ERROR, (_event, { type, details, error: cause, response, fatal }) => {
    const code = response?.code ?? 0;
    if (code > 0) on.reply();
    if (!fatal) return;
    const error =
      type === Hls.ErrorTypes.NETWORK_ERROR
        ? ((code > 0 ? audioReplyFailure(code, undefined) : undefined) ?? failure("connection"))
        : failure("unsupported-media", `${details}: ${cause.message}`);
    if (isReady) on.broken(error);
    else ready.reject(error);
  });
  hls.loadSource(Redacted.value(file.url));
  hls.attachMedia(element);
  try {
    await ready.promise;
  } catch (error) {
    hls.destroy();
    throw error;
  } finally {
    element.removeEventListener("canplay", onCanPlay);
    signal.removeEventListener("abort", onAbort);
  }
  return { close: () => hls.destroy() };
}
