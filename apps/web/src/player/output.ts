/**
 * How far the clock below can be from what is heard, measured with
 * `pnpm --filter @soundfold/web measure`. Around a join, the quieter of the two gains counts for this
 * long on each side, so that a Track is never played with the gain of a quieter one.
 */
const UNCERTAIN_SECONDS = 0.02;
const FADE_SECONDS = 0.005;
/** Firefox says that a Track has ended up to 43 ms before the last of it is heard. */
const REST_AFTER = 500;
/** A browser that refuses to play never opens the output. Playing then gives the refusal. */
const OPENS_WITHIN = 1000;

export interface Level {
  /** Seconds in the element's own time. */
  readonly from: number;
  readonly gain: number;
}

/** For how many seconds a sample of an element's time counts. */
const SAMPLE_SECONDS = 1;
/** A bigger difference means that playback jumped or stopped for a moment. */
const JUMP_SECONDS = 0.1;

/**
 * Where an element is, on the clock of the sound. Firefox's playback time can be up to 60 ms old, and is
 * never ahead of the sound. So the sample that is furthest ahead is the right one.
 */
function makeClock(element: HTMLAudioElement) {
  let samples: ReadonlyArray<{ readonly now: number; readonly offset: number }> = [];
  let last = 0;
  return (now: number) => {
    const { currentTime, playbackRate, paused } = element;
    const offset = currentTime - now * playbackRate;
    const highest = () => Math.max(...samples.map((sample) => sample.offset));
    if (paused || Math.abs(highest() - offset) > JUMP_SECONDS) samples = [];
    samples = samples.filter((sample) => now - sample.now < SAMPLE_SECONDS);
    // Until it moves, it says nothing about the sound.
    if (!paused && currentTime !== last) samples = [...samples, { now, offset }];
    last = currentTime;
    return samples.length > 0 ? now * playbackRate + highest() : currentTime;
  };
}

const setAt = (param: AudioParam, value: number, now: number) => {
  param.cancelScheduledValues(now);
  param.setValueAtTime(value, now);
};

/** The gain of each Track, and the listener's volume on top. */
export function makeOutput(elements: ReadonlyArray<HTMLAudioElement>) {
  // Playwright's WebKit for Windows has none.
  const context = "AudioContext" in globalThis ? new AudioContext() : undefined;
  const master = context?.createGain();
  if (context) master?.connect(context.destination);
  const clocks = new Map(elements.map((element) => [element, makeClock(element)]));
  const gains = new Map(
    elements.map((element) => {
      const gain = context?.createGain();
      if (context && gain && master)
        context.createMediaElementSource(element).connect(gain).connect(master);
      return [element, gain?.gain];
    }),
  );
  const seeks = new Map<HTMLAudioElement, { readonly gain: number; liftAt?: number }>();
  let volume = 1;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let opened = Promise.resolve();

  return {
    /** Call this in the listener's own tap or key press, or the browser may refuse to play. */
    open: () => {
      clearTimeout(closing);
      if (!context) return;
      const tooLong = new Promise<void>((done) => {
        setTimeout(done, OPENS_WITHIN);
      });
      opened = Promise.race([context.resume(), tooLong]).catch(() => {});
    },
    /** Wait for this before playing. Firefox drops what an element plays until the output is open. */
    opened: () => opened,
    /** An open output can keep a computer awake. */
    rest: () => {
      clearTimeout(closing);
      closing = setTimeout(() => void context?.suspend(), REST_AFTER);
    },
    /** Stops queued samples from an element that the player is about to clear. */
    silence: (element: HTMLAudioElement) => {
      seeks.delete(element);
      const param = gains.get(element);
      if (context && param) setAt(param, 0, context.currentTime);
    },
    /** Holds the lower gain while a jump can still play samples from either side. */
    limitDuringSeek: (element: HTMLAudioElement, gain: number) => {
      const param = gains.get(element);
      if (!context || !param) return;
      const limit = Math.min(gain, seeks.get(element)?.gain ?? gain);
      seeks.set(element, { gain: limit });
      setAt(param, limit, context.currentTime);
    },
    setVolume: (value: number) => {
      volume = value;
      if (context) master?.gain.setTargetAtTime(value, context.currentTime, 0.01);
    },
    /**
     * Sets the gain now and at the joins to come. Call it again whenever playback may have moved, such
     * as after a pause, a jump or a stall, because the browser can't tie a gain to a moment in the audio.
     */
    follow: (element: HTMLAudioElement, levels: ReadonlyArray<Level>) => {
      const now = context?.currentTime ?? 0;
      const time = clocks.get(element)?.(now) ?? element.currentTime;
      const heard = levels.findLast(({ from }) => from <= time) ?? levels[0];
      if (!heard) return;
      const param = gains.get(element);
      if (!context || !param) {
        // Without a gain of its own, an element can only be turned down.
        element.volume = Math.min(1, heard.gain * volume);
        return;
      }
      const near = levels.filter(
        ({ from }) => from > time - UNCERTAIN_SECONDS && from <= time + UNCERTAIN_SECONDS,
      );
      const before = levels.findLast(({ from }) => from <= time - UNCERTAIN_SECONDS);
      let gain = Math.min((before ?? heard).gain, ...near.map((level) => level.gain));
      const seek = seeks.get(element);
      if (seek && element.seeking) {
        delete seek.liftAt;
        setAt(param, Math.min(seek.gain, gain), now);
        return;
      }
      let liftAt = now;
      if (seek) {
        // The reported seek can finish before the old samples have left the element.
        seek.liftAt ??= now + UNCERTAIN_SECONDS;
        liftAt = seek.liftAt;
        if (now >= liftAt) seeks.delete(element);
      }
      const immediate = seek && now < liftAt ? Math.min(seek.gain, gain) : gain;
      setAt(param, immediate, now);
      if (element.paused) return;
      let scheduleFrom = now;
      if (immediate < gain) {
        param.setValueAtTime(immediate, liftAt);
        scheduleFrom = liftAt + FADE_SECONDS;
        param.linearRampToValueAtTime(gain, scheduleFrom);
      }
      for (const next of levels) {
        if (next.from <= time - UNCERTAIN_SECONDS) continue;
        const join = now + (next.from - time) / element.playbackRate;
        const at = next.gain < gain ? join - UNCERTAIN_SECONDS : join + UNCERTAIN_SECONDS;
        const start = Math.max(scheduleFrom, at);
        param.setValueAtTime(gain, start);
        param.linearRampToValueAtTime(next.gain, start + FADE_SECONDS);
        ({ gain } = next);
      }
    },
    close: () => {
      clearTimeout(closing);
      void context?.close();
    },
  };
}
