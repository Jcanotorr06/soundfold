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

/** The lowest gain across the Tracks that could be playing during this stretch. */
function quietestBetween(levels: ReadonlyArray<Level>, from: number, through: number) {
  const first = levels.findLast((level) => level.from <= from) ?? levels[0];
  const later = levels.filter((level) => level.from > from && level.from <= through);
  return Math.min(first?.gain ?? Infinity, ...later.map(({ gain }) => gain));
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
  const sleep = context?.createGain();
  if (context && master && sleep) master.connect(sleep).connect(context.destination);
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
  let sleepGain = 1;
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
    limitDuringSeek: (element: HTMLAudioElement, levels: ReadonlyArray<Level>, target: number) => {
      const param = gains.get(element);
      if (!context || !param) return;
      const now = context.currentTime;
      const from = clocks.get(element)?.(now) ?? element.currentTime;
      const rate = Math.max(1, element.playbackRate);
      const around = (time: number) =>
        quietestBetween(levels, time - UNCERTAIN_SECONDS, time + UNCERTAIN_SECONDS * rate);
      const gain = Math.min(around(from), around(target), seeks.get(element)?.gain ?? Infinity);
      seeks.set(element, { gain });
      clocks.set(element, makeClock(element));
      setAt(param, gain, now);
    },
    setVolume: (value: number) => {
      volume = value;
      if (context) master?.gain.setTargetAtTime(value, context.currentTime, 0.01);
    },
    /** A fade uses wall time. A boundary uses the same audio clock as Track joins. */
    followSleep: (
      fade: { readonly left: number; readonly duration: number } | undefined,
      at: { readonly element: HTMLAudioElement; readonly position: number } | undefined,
      asleep: boolean,
    ) => {
      sleepGain = asleep ? 0 : fade ? Math.min(1, fade.left / fade.duration) : 1;
      if (!context || !sleep) return;
      const now = context.currentTime;
      setAt(sleep.gain, sleepGain, now);
      if (fade && fade.left > 0) {
        if (fade.left > fade.duration)
          sleep.gain.setValueAtTime(1, now + fade.left - fade.duration);
        sleep.gain.linearRampToValueAtTime(0, now + fade.left);
      }
      if (at && !at.element.paused && !at.element.seeking) {
        const heard = clocks.get(at.element)?.(now) ?? at.element.currentTime;
        const remaining = (at.position - heard) / at.element.playbackRate;
        sleep.gain.setValueAtTime(0, now + Math.max(0, remaining));
      }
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
        element.volume = Math.min(1, heard.gain * volume) * sleepGain;
        return;
      }
      const rate = element.playbackRate;
      const seek = seeks.get(element);
      if (seek && element.seeking) {
        delete seek.liftAt;
        setAt(param, seek.gain, now);
        return;
      }
      // The reported seek can finish before the old samples have left the element.
      const liftAt = seek ? (seek.liftAt ??= now + UNCERTAIN_SECONDS) : now;
      const holding = seek && now < liftAt;
      if (seek && !holding) seeks.delete(element);

      const planAt = holding ? liftAt : now;
      const planTime = element.paused ? time : time + (planAt - now) * rate;
      const guard = UNCERTAIN_SECONDS * (holding ? Math.max(1, rate) : 1);
      // Keep the upward guard at the start of the fade and look ahead for a downward guard.
      const through = planTime + guard + (holding ? FADE_SECONDS * rate : 0);
      let gain = quietestBetween(levels, planTime - guard, through);
      const immediate = holding
        ? Math.min(seek.gain, quietestBetween(levels, time - UNCERTAIN_SECONDS, through))
        : gain;
      setAt(param, immediate, now);
      if (element.paused) return;
      let scheduleFrom = planAt;
      if (immediate < gain) {
        param.setValueAtTime(immediate, planAt);
        scheduleFrom += FADE_SECONDS;
        param.linearRampToValueAtTime(gain, scheduleFrom);
      }
      for (const next of levels) {
        if (next.from <= planTime - guard) continue;
        const join = planAt + (next.from - planTime) / rate;
        const at = next.gain < gain ? join - UNCERTAIN_SECONDS : join + UNCERTAIN_SECONDS;
        if (holding && at < planAt && next.gain > gain) continue;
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
