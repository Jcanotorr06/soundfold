/**
 * How far a browser's playback time can be from what is heard, measured with
 * `measure:web`. Around a join, the quieter of the two gains counts for this long on each side, so
 * that a Track is never played with the gain of a quieter one.
 */
const UNCERTAIN_SECONDS = 0.04;
const FADE_SECONDS = 0.005;
/** Firefox says that a Track has ended up to 43 ms before the last of it is heard. */
const REST_AFTER = 500;

export interface Level {
  /** Seconds in the element's own time. */
  readonly from: number;
  readonly gain: number;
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
  const gains = new Map(
    elements.map((element) => {
      const gain = context?.createGain();
      if (context && gain && master)
        context.createMediaElementSource(element).connect(gain).connect(master);
      return [element, gain?.gain];
    }),
  );
  let volume = 1;
  let resting: ReturnType<typeof setTimeout> | undefined;

  return {
    /** Call this in the listener's own tap or key press, or the browser may refuse to play. */
    open: () => {
      clearTimeout(resting);
      void context?.resume();
    },
    /** An open output can keep a computer awake. */
    rest: () => {
      clearTimeout(resting);
      resting = setTimeout(() => void context?.suspend(), REST_AFTER);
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
      const time = element.currentTime;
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
      const now = context.currentTime;
      let gain = Math.min((before ?? heard).gain, ...near.map((level) => level.gain));
      setAt(param, gain, now);
      if (element.paused) return;
      for (const next of levels) {
        if (next.from <= time - UNCERTAIN_SECONDS) continue;
        const join = now + (next.from - time) / element.playbackRate;
        const at = next.gain < gain ? join - UNCERTAIN_SECONDS : join + UNCERTAIN_SECONDS;
        const start = Math.max(now, at);
        param.setValueAtTime(gain, start);
        param.linearRampToValueAtTime(next.gain, start + FADE_SECONDS);
        ({ gain } = next);
      }
    },
    close: () => {
      clearTimeout(resting);
      void context?.close();
    },
  };
}
