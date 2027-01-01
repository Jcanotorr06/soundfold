import { type Bytes, joinBytes } from "./bytes.ts";

/** What a FLAC file says about itself. */
export interface FlacFormat {
  readonly sampleRate: number;
  readonly channels: number;
  readonly bitsPerSample: number;
  /** 0 when the file doesn't say. */
  readonly totalSamples: number;
  readonly blockSize: number;
  /** The STREAMINFO block as it is in the file, which a decoder needs. */
  readonly streamInfo: Bytes;
}

export interface FlacFrame {
  readonly firstSample: number;
  readonly samples: number;
  readonly bytes: Bytes;
}

const CRC_8 = Uint8Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc & 0x80 ? 0x07 : 0);
  return crc;
});

/** The longest header a frame can have. */
const HEADER = 16;
const LAST_BLOCK = 0x80;

function readFormat(streamInfo: Bytes): FlacFormat {
  const view = new DataView(streamInfo.buffer, streamInfo.byteOffset, streamInfo.length);
  const packed = view.getUint32(10);
  return {
    sampleRate: packed >>> 12,
    channels: ((packed >>> 9) & 7) + 1,
    bitsPerSample: ((packed >>> 4) & 31) + 1,
    totalSamples: (packed & 15) * 2 ** 32 + view.getUint32(14),
    blockSize: view.getUint16(2),
    streamInfo,
  };
}

/** The frame or sample number, which is written the way UTF-8 writes a character. */
function readNumber(bytes: Bytes, at: number) {
  const first = bytes[at] ?? 0;
  if (first < 0x80) return { value: first, end: at + 1 };
  const length = Math.clz32(~(first << 24));
  if (length < 2 || length > 7) return undefined;
  let value = length === 7 ? 0 : first & (0x7f >> length);
  for (let index = 1; index < length; index++) {
    const next = bytes[at + index] ?? 0;
    if (next >> 6 !== 2) return undefined;
    value = value * 64 + (next & 63);
  }
  return { value, end: at + length };
}

/** Audio can hold the same two bytes that start a frame, so the header's checksum must fit too. */
function readHeader(bytes: Bytes, at: number, format: FlacFormat) {
  const [sync = 0, strategy = 0, sizes = 0, channels = 0] = bytes.subarray(at, at + 4);
  if (sync !== 0xff || strategy >> 1 !== 0x7c || channels & 1) return undefined;
  const block = sizes >> 4;
  const rate = sizes & 15;
  if (block === 0 || rate === 15 || channels >> 4 > 10) return undefined;
  const number = readNumber(bytes, at + 4);
  if (!number) return undefined;
  let { end } = number;
  let samples: number;
  if (block === 1) samples = 192;
  else if (block <= 5) samples = 576 << (block - 2);
  else if (block === 6) samples = (bytes[end++] ?? 0) + 1;
  else if (block === 7) samples = (((bytes[end++] ?? 0) << 8) | (bytes[end++] ?? 0)) + 1;
  else samples = 256 << (block - 8);
  if (rate === 12) end += 1;
  else if (rate > 12) end += 2;
  let crc = 0;
  for (let index = at; index < end; index++) crc = CRC_8[crc ^ (bytes[index] ?? 0)] ?? 0;
  if (crc !== bytes[end]) return undefined;
  return {
    firstSample: strategy & 1 ? number.value : number.value * format.blockSize,
    samples,
  };
}

/**
 * Splits a FLAC file into frames as it arrives. With a format, it can start anywhere in the file, and
 * finds the first whole frame itself.
 */
export function makeFlacReader(known?: FlacFormat) {
  let format = known;
  let pending: Bytes = new Uint8Array(0);
  /** Bytes still to be thrown away, such as those of an embedded picture. */
  let skip = 0;
  let opened = known !== undefined;
  let inFrames = known !== undefined;
  /** Where to look on for the end of the first pending frame. */
  let searched = 0;
  let notFlac = false;
  let metadataBytes = 0;

  /** Reads one block. Returns false when there is no other, or when it needs more bytes. */
  function readMetadata(): boolean {
    if (inFrames || notFlac || skip > 0) return false;
    if (!opened) {
      if (pending.length < 10) return false;
      const start = String.fromCharCode(...pending.subarray(0, 4));
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- Tags that some programs put first.
      if (start.startsWith("ID3")) {
        const [a = 0, b = 0, c = 0, d = 0] = pending.subarray(6, 10);
        drop(10 + ((a << 21) | (b << 14) | (c << 7) | d));
        return true;
      }
      if (start !== "fLaC") {
        notFlac = true;
        return false;
      }
      opened = true;
      drop(4);
    }
    if (pending.length < 4) return false;
    const [type = 0, a = 0, b = 0, c = 0] = pending;
    const length = (a << 16) | (b << 8) | c;
    if ((type & 0x7f) === 0) {
      if (pending.length < 4 + length) return false;
      format = readFormat(pending.slice(4, 4 + length));
    }
    inFrames = (type & LAST_BLOCK) !== 0;
    drop(4 + length);
    return true;
  }

  function drop(count: number) {
    metadataBytes += count;
    skip = Math.max(0, count - pending.length);
    pending = pending.subarray(count);
  }

  function nextHeader(from: number, until: number, stream: FlacFormat) {
    for (let at = pending.indexOf(0xff, from); at !== -1 && at < until;) {
      const header = readHeader(pending, at, stream);
      if (header) return { ...header, at };
      at = pending.indexOf(0xff, at + 1);
    }
    return undefined;
  }

  function takeFrames(stream: FlacFormat, ended: boolean): Array<FlacFrame> {
    const frames: Array<FlacFrame> = [];
    // No frame is much larger than its samples uncompressed.
    const longest = (stream.blockSize * stream.channels * (stream.bitsPerSample + 1)) / 8 + 1024;
    for (;;) {
      const until = ended ? pending.length : pending.length - HEADER;
      const first = nextHeader(0, until, stream);
      if (!first) {
        // Nothing before here starts a frame.
        pending = pending.subarray(Math.max(0, until));
        searched = 0;
        return frames;
      }
      if (first.at > 0) {
        pending = pending.subarray(first.at);
        searched = 0;
        continue;
      }
      const following = first.firstSample + first.samples;
      let next = nextHeader(Math.max(1, searched), until, stream);
      while (next && next.firstSample !== following) next = nextHeader(next.at + 1, until, stream);
      if (!next && pending.length > longest) {
        // Damaged, or not a frame at all. What comes after a damaged one is close by.
        next = nextHeader(1, until, stream);
        const missing = next ? next.firstSample - following : 0;
        if (!next || missing <= 0 || missing > stream.sampleRate * 10) {
          pending = pending.subarray(1);
          searched = 0;
          continue;
        }
      }
      if (!next && !ended) {
        searched = Math.max(1, until);
        return frames;
      }
      const end = next?.at ?? pending.length;
      frames.push({
        firstSample: first.firstSample,
        samples: next ? next.firstSample - first.firstSample : first.samples,
        bytes: pending.subarray(0, end),
      });
      pending = pending.subarray(end);
      searched = 0;
      if (!next) return frames;
    }
  }

  return {
    get format() {
      return inFrames ? format : undefined;
    },
    /** Where the frames begin in the file. */
    get audioStart() {
      return metadataBytes;
    },
    /** Whether the first bytes were those of something else. */
    get notFlac() {
      return notFlac;
    },
    push(chunk: Bytes): ReadonlyArray<FlacFrame> {
      const skipped = Math.min(skip, chunk.length);
      skip -= skipped;
      if (notFlac) return [];
      pending = joinBytes([pending, chunk.subarray(skipped)]);
      while (readMetadata());
      return format && inFrames && skip === 0 ? takeFrames(format, false) : [];
    },
    /** The last frame ends where the file does. */
    end: (): ReadonlyArray<FlacFrame> => (format && inFrames ? takeFrames(format, true) : []),
  };
}
