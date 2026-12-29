import { type Bytes, joinBytes } from "./bytes.ts";

/** The words browsers know for FLAC inside MP4. */
const FLAC_IN_MP4 = "audio/mp4;codecs=flac";

export const canJoinFlac = () =>
  "MediaSource" in globalThis && MediaSource.isTypeSupported(FLAC_IN_MP4);

/**
 * Once Web Audio plays an element, Firefox counts all that it has played again when the sample rate
 * changes, and stays silent until the time is right. After a long Track that takes minutes.
 */
const KEEPS_RATE = navigator.userAgent.toLowerCase().includes("firefox");

/** What was played stays this long, for a short jump back. */
const KEEP_SECONDS = 20;

/** One stretch of sound that an audio element plays through without a gap, filled as it plays. */
export const openGaplessBuffer = (element: HTMLAudioElement) =>
  openMediaBuffer(element, FLAC_IN_MP4);

export function openMediaBuffer(element: HTMLAudioElement, type: string) {
  const media = new MediaSource();
  const address = URL.createObjectURL(media);
  element.src = address;
  let buffer: SourceBuffer | undefined;
  let firstRate: number | undefined;
  const closed = new AbortController();
  const opened = Promise.withResolvers<void>();
  let openError: unknown;
  function open() {
    try {
      buffer = media.addSourceBuffer(type);
    } catch (error) {
      openError = error;
    }
    settle();
  }
  function settle() {
    URL.revokeObjectURL(address);
    media.removeEventListener("sourceopen", open);
    element.removeEventListener("error", settle);
    opened.resolve();
  }
  media.addEventListener("sourceopen", open, { once: true });
  element.addEventListener("error", settle, { once: true });
  // The browser allows one change at a time.
  let last: Promise<unknown> = opened.promise;

  function change(work: (target: SourceBuffer) => void): Promise<void> {
    const changed = last.then(
      () =>
        new Promise<void>((resolve, reject) => {
          if (!buffer) return reject(openError ?? new Error("The buffer is closed."));
          const target = buffer;
          const done = (error?: Error) => {
            target.removeEventListener("updateend", finish);
            target.removeEventListener("error", fail);
            element.removeEventListener("error", fail);
            closed.signal.removeEventListener("abort", fail);
            if (error) reject(error);
            else resolve();
          };
          const finish = () => done();
          const fail = () => done(new Error("The browser can't read this audio."));
          target.addEventListener("updateend", finish);
          target.addEventListener("error", fail);
          element.addEventListener("error", fail);
          closed.signal.addEventListener("abort", fail, { once: true });
          try {
            work(target);
            if (!target.updating) done();
          } catch (error) {
            done(error instanceof Error ? error : new Error("The buffer refused this audio."));
          }
        }),
    );
    last = changed.catch(() => {});
    return changed;
  }

  return {
    /** Whether a Track with this sample rate can follow the ones before it. */
    takes: (sampleRate: number) => {
      firstRate ??= sampleRate;
      return !KEEPS_RATE || sampleRate === firstRate;
    },
    /** `startSeconds` is where the Track begins in this buffer. */
    append: async (bytes: ReadonlyArray<Bytes>, startSeconds?: number) => {
      await change((target) => {
        const old = element.currentTime - KEEP_SECONDS;
        const first = target.buffered.length > 0 ? target.buffered.start(0) : old;
        // Not every time, because each removal takes a moment.
        if (old - first > KEEP_SECONDS) target.remove(0, old);
      });
      await change((target) => {
        if (startSeconds !== undefined) target.timestampOffset = startSeconds;
        target.appendBuffer(joinBytes(bytes));
      });
    },
    /** Takes out everything from here on. */
    cut: (fromSeconds: number) => change((target) => target.remove(fromSeconds, Infinity)),
    /** Nothing follows, so the element may end. Adding or cutting opens it again. */
    finish: () =>
      change(() => {
        if (media.readyState === "open") media.endOfStream();
      }),
    holds: (seconds: number) => {
      const ranges = buffer?.buffered;
      return Array.from({ length: ranges?.length ?? 0 }).some(
        (_, index) =>
          ranges !== undefined &&
          ranges.start(index) <= seconds &&
          seconds < ranges.end(index) - 0.05,
      );
    },
    close: () => {
      buffer = undefined;
      closed.abort();
      settle();
    },
  };
}

export type GaplessBuffer = ReturnType<typeof openGaplessBuffer>;
