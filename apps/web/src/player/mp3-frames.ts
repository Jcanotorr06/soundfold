import { type Bytes, joinBytes } from "./bytes.ts";
import { failure } from "./media-file.ts";

const MPEG1_RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_RATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES = [44_100, 48_000, 32_000];

function readHeader(bytes: Bytes, at: number) {
  const [sync = 0, flags = 0, rates = 0, mode = 0] = bytes.subarray(at, at + 4);
  const version = (flags >> 3) & 3;
  const layer = (flags >> 1) & 3;
  if (sync !== 255 || (flags & 0xe0) !== 0xe0 || version === 1 || layer !== 1) return;
  const mpeg1 = version === 3;
  const bitRate = (mpeg1 ? MPEG1_RATES : MPEG2_RATES)[rates >> 4];
  const baseRate = SAMPLE_RATES[(rates >> 2) & 3];
  if (!bitRate || !baseRate) return;
  const sampleRate = baseRate / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  const samples = mpeg1 ? 1152 : 576;
  const channels = mode >> 6 === 3 ? 1 : 2;
  const length = Math.floor((samples * bitRate * 125) / sampleRate) + ((rates >> 1) & 1);
  const sideInfo = mpeg1 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17;
  const xingAt = 4 + (flags & 1 ? 0 : 2) + sideInfo;
  return { sampleRate, samples, channels, length, xingAt };
}

const begins = (bytes: Bytes, at: number, name: ReadonlyArray<number>) =>
  name.every((byte, i) => bytes[at + i] === byte);
const ID3 = [0x49, 0x44, 0x33];
const ID3V1 = [0x54, 0x41, 0x47]; // TAG
const XING = [0x58, 0x69, 0x6e, 0x67];
const INFO = [0x49, 0x6e, 0x66, 0x6f];
const VBRI = [0x56, 0x42, 0x52, 0x49];

type Header = NonNullable<ReturnType<typeof readHeader>>;

interface Mp3Frame {
  readonly bytes: Bytes;
  readonly firstSample: number;
  readonly samples: number;
}

/** Reads complete Layer III frames and counts samples through the bitrate changes. */
export async function* readMp3Frames(
  read: () => Promise<Bytes | undefined>,
  positionSeconds: number,
) {
  let tail: Bytes = new Uint8Array();
  let format: Header | undefined;
  let firstSample = 0;
  let skip = 0;
  let atStart = true;
  let trailingTag = false;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- The bytes of a file arrive one after another.
    const chunk = await read();
    if (!chunk) break;
    const bytes = joinBytes([tail, chunk]);
    const frames: Array<Mp3Frame> = [];
    let at = Math.min(skip, bytes.length);
    skip -= at;
    while (!trailingTag && at + 4 <= bytes.length) {
      if (atStart && begins(bytes, at, ID3)) {
        if (at + 10 > bytes.length) break;
        const size = bytes.subarray(at + 6, at + 10);
        if (size.some((byte) => byte > 127)) throw failure("unsupported-media");
        const footer = (bytes[at + 5] ?? 0) & 0x10 ? 10 : 0;
        const end = at + 10 + size.reduce((total, byte) => total * 128 + byte, 0) + footer;
        at = Math.min(end, bytes.length);
        skip = end - at;
        continue;
      }
      const header = readHeader(bytes, at);
      if (!header) {
        if (format && begins(bytes, at, ID3V1)) {
          trailingTag = true;
          break;
        }
        throw failure("unsupported-media");
      }
      if (at + header.length > bytes.length) break;
      const frame = bytes.subarray(at, at + header.length);
      at += header.length;
      format ??= header;
      if (format.sampleRate !== header.sampleRate || format.channels !== header.channels)
        throw failure("unsupported-media");
      const metadata =
        atStart &&
        (begins(frame, header.xingAt, XING) ||
          begins(frame, header.xingAt, INFO) ||
          begins(frame, 36, VBRI));
      atStart = false;
      if (metadata) continue;
      // Give the decoder time to fill the bit reservoir before the requested audio.
      if (firstSample + header.samples > (positionSeconds - 1) * header.sampleRate)
        frames.push({ bytes: frame, firstSample, samples: header.samples });
      firstSample += header.samples;
    }
    tail = trailingTag ? new Uint8Array() : bytes.subarray(at);
    const [first, ...rest] = frames;
    if (format && first) {
      const complete: readonly [Mp3Frame, ...ReadonlyArray<Mp3Frame>] = [first, ...rest];
      yield { sampleRate: format.sampleRate, channels: format.channels, frames: complete };
    }
  }
  if (!format || tail.length > 0 || skip > 0) throw failure("unsupported-media");
}
