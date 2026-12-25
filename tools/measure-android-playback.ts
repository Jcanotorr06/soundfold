import { execFileSync } from "node:child_process";

const rate = 48_000;
const windowFrames = rate / 2;

function readRecording(file: string) {
  return execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(rate), "pipe:1"],
    { maxBuffer: 16 * 1024 * 1024 },
  );
}

// Fit sine and cosine as in the Android prototype. The phase of a capture can start anywhere.
function toneAmplitude(pcm: Buffer, start: number, frequency: number) {
  let sine = 0;
  let cosine = 0;
  for (let frame = 0; frame < windowFrames; frame++) {
    const angle = (2 * Math.PI * frequency * frame) / rate;
    const sample = pcm.readInt16LE((start + frame) * 2) / 32_768;
    sine += sample * Math.sin(angle);
    cosine += sample * Math.cos(angle);
  }
  return (2 * Math.hypot(sine, cosine)) / windowFrames;
}

function peaks(pcm: Buffer, frequencies: ReadonlyArray<number>) {
  const amplitudes = new Map<number, number>();
  for (const frequency of frequencies) {
    let peak = 0;
    for (let start = 0; start + windowFrames <= pcm.length / 2; start += windowFrames) {
      peak = Math.max(peak, toneAmplitude(pcm, start, frequency));
    }
    amplitudes.set(frequency, peak);
  }
  return amplitudes;
}

const [plain, reduced, book] = process.argv.slice(2);
if (plain === undefined || reduced === undefined || book === undefined) {
  throw new Error(
    "Pass three recordings: the original Track, the Track with ReplayGain and the Book before and after seeking.",
  );
}

const bookCapture = readRecording(book);
if (bookCapture.length > 25 * rate * 2) {
  throw new Error(
    "Record the Book from the start, then seek and stop the capture within 25 seconds.",
  );
}
const original = peaks(readRecording(plain), [440]).get(440) ?? 0;
const adjusted = peaks(readRecording(reduced), [440]).get(440) ?? 0;
const bookTones = peaks(bookCapture, [220, 330]);
const delta = 20 * Math.log10(adjusted / original);
console.log(`Track with ReplayGain: ${delta.toFixed(2)} dB relative to the original`);
console.log(
  `Book: 220 Hz amplitude ${bookTones.get(220)?.toFixed(4)}, 330 Hz amplitude ${bookTones.get(330)?.toFixed(4)}`,
);
if (
  !Number.isFinite(delta) ||
  Math.abs(delta + 12) > 0.5 ||
  [...bookTones.values()].some((level) => level < 0.005)
) {
  console.error("Expected a 12 dB reduction and audible tones from both Book files.");
  process.exitCode = 1;
}
