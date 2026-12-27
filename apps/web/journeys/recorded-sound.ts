// What the measurements of both players find in a recording of what was played.

export interface Recording {
  readonly rate: number;
  readonly samples: Float32Array;
}

/** Anything softer counts as quiet. */
const QUIET = 0.005;

/** The longest quiet stretch, in seconds. */
function longestQuiet(samples: Float32Array, rate: number) {
  let run = 0;
  let longest = 0;
  for (const sample of samples) {
    run = Math.abs(sample) < QUIET ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return longest / rate;
}

/** Where a steady tone is in its wave, in radians, and how loud it is. */
function fitTone(samples: Float32Array, radians: number) {
  let sine = 0;
  let cosine = 0;
  samples.forEach((sample, index) => {
    sine += sample * Math.sin(index * radians);
    cosine += sample * Math.cos(index * radians);
  });
  return {
    phase: Math.atan2(cosine, sine),
    level: (2 * Math.hypot(sine, cosine)) / samples.length,
  };
}

/** Where the sound begins and ends, in samples. */
export const soundEnds = ({ samples }: Recording) => ({
  first: samples.findIndex((sample) => Math.abs(sample) > QUIET),
  last: samples.findLastIndex((sample) => Math.abs(sample) > QUIET),
});

/** Compares a tone that was cut into two Tracks with the original. */
export function measureJoin(
  { rate, samples }: Recording,
  { hertz, joinSeconds }: { readonly hertz: number; readonly joinSeconds: number },
) {
  const join = Math.round(joinSeconds * rate);
  const radians = (2 * Math.PI * hertz) / rate;
  const size = Math.round(rate / 10);
  const [before, after] = [join - 3 * size, join + 2 * size];
  const old = fitTone(samples.subarray(before, before + size), radians);
  const next = fitTone(samples.subarray(after, after + size), radians);
  const change = next.phase - old.phase - (after - before) * radians;
  return {
    quietSeconds: longestQuiet(samples.subarray(join - rate / 2, join + rate / 2), rate),
    slipSamples: Math.atan2(Math.sin(change), Math.cos(change)) / radians,
    levelBefore: old.level,
    levelAfter: next.level,
  };
}

/** The longest quiet stretch between the first and the last sound. */
export function longestQuietInside(recording: Recording) {
  const { first, last } = soundEnds(recording);
  return longestQuiet(recording.samples.subarray(first, last), recording.rate);
}

/** Each wave of a recorded tone: when it began, how high it sounds, and its loudest sample. */
export function wavesIn({ rate, samples }: Recording) {
  const waves: Array<{ readonly at: number; readonly hertz: number; readonly peak: number }> = [];
  let start = 0;
  let peak = 0;
  samples.forEach((sample, index) => {
    const before = samples[index - 1] ?? 0;
    if (before < 0 && sample >= 0) {
      // Between two samples, where the line crosses zero.
      const crossing = index - sample / (sample - before);
      waves.push({ at: start / rate, hertz: rate / (crossing - start), peak });
      start = crossing;
      peak = 0;
    }
    peak = Math.max(peak, Math.abs(sample));
  });
  return waves;
}

export const milliseconds = (seconds: number) => `${(seconds * 1000).toFixed(1)} ms`;
export const decibels = (ratio: number) => `${(20 * Math.log10(ratio)).toFixed(2)} dB`;
