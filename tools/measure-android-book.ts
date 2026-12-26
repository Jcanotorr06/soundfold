import { execFileSync } from "node:child_process";

// Checks a recording of the playback proof's two-file Book: pnpm measure:android-book <recording>.
// docs/testing.md#android-playback-proof

const rate = 48_000;
const windowFrames = rate / 2;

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

function peak(pcm: Buffer, frequency: number) {
  let highest = 0;
  for (let start = 0; start + windowFrames <= pcm.length / 2; start += windowFrames) {
    highest = Math.max(highest, toneAmplitude(pcm, start, frequency));
  }
  return highest;
}

const [file] = process.argv.slice(2);
if (file === undefined) throw new Error("Pass a recording of the Book before and after seeking.");

const recording = execFileSync(
  "ffmpeg",
  ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(rate), "pipe:1"],
  { maxBuffer: 16 * 1024 * 1024 },
);
if (recording.length > 25 * rate * 2) {
  throw new Error(
    "Record the Book from the start, then seek and stop the capture within 25 seconds.",
  );
}
const first = peak(recording, 220);
const second = peak(recording, 330);
console.log(`Book: 220 Hz amplitude ${first.toFixed(4)}, 330 Hz amplitude ${second.toFixed(4)}`);
if (first < 0.005 || second < 0.005) {
  console.error("Expected audible tones from both Book files.");
  process.exitCode = 1;
}
