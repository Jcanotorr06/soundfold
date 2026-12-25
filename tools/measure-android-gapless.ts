import { execFileSync } from "node:child_process";

// The prototype cuts a continuous 441 Hz tone at these frame offsets at 44.1 kHz.
const joins = [176_717, 354_126];
const rate = 48_000;
const radiansPerFrame = (2 * Math.PI * 441) / rate;

function measure(file: string) {
  const pcm = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(rate), "pipe:1"],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  const samples = Array.from({ length: pcm.length / 2 }, (_, index) => pcm.readInt16LE(index * 2));
  const onset = samples.findIndex((sample) => Math.abs(sample) > 500);
  if (onset < 0 || samples.length < onset + rate * 12) {
    throw new Error(`${file} does not contain the complete generated queue.`);
  }
  const phase = (start: number) => {
    let sine = 0;
    let cosine = 0;
    for (let i = start; i < start + 2400; i++) {
      const sample = samples[i] ?? 0;
      sine += sample * Math.sin(i * radiansPerFrame);
      cosine += sample * Math.cos(i * radiansPerFrame);
    }
    return Math.atan2(cosine, sine);
  };

  console.log(file);
  for (const [index, join] of joins.entries()) {
    const center = onset + Math.round((join * rate) / 44_100);
    let quiet = 0;
    let longest = 0;
    for (const sample of samples.slice(center - 3600, center + 3600)) {
      quiet = Math.abs(sample) <= 30 ? quiet + 1 : 0;
      longest = Math.max(longest, quiet);
    }
    const delta = phase(center + 3600) - phase(center - 6000);
    const slip = Math.atan2(Math.sin(delta), Math.cos(delta)) / radiansPerFrame;
    console.log(
      `Join ${index + 1}: ${((1000 * longest) / rate).toFixed(3)} ms quiet, ${slip.toFixed(2)} samples of phase slip modulo one cycle.`,
    );
  }
}

const files = process.argv.slice(2);
if (files.length === 0) throw new Error("Pass the recordings of the generated gapless queues.");
for (const file of files) measure(file);
