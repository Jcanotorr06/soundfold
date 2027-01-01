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

/** How loud a tone is in each half second, whatever else sounds. */
export function toneLevels({ rate, samples }: Recording, hertz: number) {
  const size = Math.round(rate / 2);
  return Array.from({ length: Math.floor(samples.length / size) }, (_, index) => {
    const part = samples.subarray(index * size, (index + 1) * size);
    return fitTone(part, (2 * Math.PI * hertz) / rate).level;
  });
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

/** The parts with sound, where at least this many seconds of quiet are between them. */
export function soundsIn(
  { rate, samples }: Recording,
  quietSeconds: number,
): ReadonlyArray<Recording> {
  const sounds: Array<Recording> = [];
  let start = -1;
  let last = 0;
  const end = () => sounds.push({ rate, samples: samples.subarray(start, last + 1) });
  samples.forEach((sample, index) => {
    if (Math.abs(sample) <= QUIET) return;
    if (start !== -1 && index - last > quietSeconds * rate) {
      end();
      start = index;
    } else if (start === -1) start = index;
    last = index;
  });
  if (start !== -1) end();
  return sounds;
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

/** Compare the decoded output with the fixture's original frequency sweep. */
export function seekError(recording: Recording, target: number, sweep: number) {
  const onset = recording.samples.findIndex((sample) => Math.abs(sample) > 0.05);
  if (onset < 0) throw new Error("Nothing was heard.");
  const start = onset / recording.rate;
  const part = wavesIn(recording).filter(({ at }) => at > start + 0.3 && at < start + 1.3);
  const [first, last] = [part.at(0), part.at(-1)];
  if (!first || !last) throw new Error("Nothing was heard in the comparison window.");
  const hertz = (part.length - 1) / (last.at - first.at);
  return (hertz - 220) / sweep - ((first.at + last.at) / 2 - start) - target;
}

/** A tone that rises, so the pitch tells the place and how fast it goes by. */
export interface Rising {
  readonly lowest: number;
  /** Hertz in each second. */
  readonly rise: number;
}

/** How high it sounds around a moment. The middle wave isn't moved by one that was cut. */
export function pitchAt(recording: Recording, moment: number) {
  const near = wavesIn(recording)
    .filter(({ at }) => Math.abs(at - moment) < 0.25)
    .map(({ hertz }) => hertz)
    .toSorted((one, other) => one - other);
  return near[Math.floor(near.length / 2)] ?? 0;
}

/** How fast a rising tone was really played, and how its pitch compares with the original's. */
export function measureSpeed(
  recording: Recording,
  { lowest, rise }: Rising,
  { from, speed }: { readonly from: number; readonly speed: number },
) {
  const start = soundEnds(recording).first / recording.rate;
  const [early, late] = [pitchAt(recording, start + 1), pitchAt(recording, start + 4)];
  return {
    speed: (late - early) / 3 / rise,
    pitch: early / (lowest + rise * (from + speed)),
  };
}

export const milliseconds = (seconds: number) => `${(seconds * 1000).toFixed(1)} ms`;
export const decibels = (ratio: number) => `${(20 * Math.log10(ratio)).toFixed(2)} dB`;
