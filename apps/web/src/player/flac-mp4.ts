import { type Bytes, joinBytes } from "./bytes.ts";
import type { FlacFormat, FlacFrame } from "./flac.ts";

// Browsers play FLAC without gaps only from Media Source Extensions, and only when it is packed as
// fragmented MP4. This packs the frames of a file as they are, without decoding them.
// https://github.com/xiph/flac/blob/1.5.0/doc/isoflac.txt

type Part = Bytes | ReadonlyArray<number>;

const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
const u32 = (value: number) => [...u16(value >>> 16), ...u16(value)];
const u64 = (value: number) => [...u32(Math.floor(value / 2 ** 32)), ...u32(value >>> 0)];
const zeros = (count: number) => Array.from({ length: count }, () => 0);
const name = (text: string) => Array.from(text, (letter) => letter.charCodeAt(0));

function box(type: string, ...parts: ReadonlyArray<Part>): Bytes {
  const length = parts.reduce((total, part) => total + part.length, 8);
  return joinBytes([u32(length), name(type), ...parts]);
}

const UNCHANGED = [u32(0x10000), zeros(12), u32(0x10000), zeros(12), u32(0x40000000)].flat();
const TRACK = u32(1);

/** Comes before the first frames, and again when the format changes. */
export function flacStart(format: FlacFormat): Bytes {
  const { sampleRate, channels, bitsPerSample, streamInfo } = format;
  const timescale = u32(sampleRate);
  const entry = box(
    "fLaC",
    [...zeros(6), ...u16(1), ...zeros(8)],
    [...u16(channels), ...u16(bitsPerSample), ...zeros(4)],
    // It has room for rates up to 65,535 Hz. The decoder reads the real one from STREAMINFO.
    [...u16(sampleRate > 0xffff ? 0 : sampleRate), ...zeros(2)],
    box("dfLa", zeros(4), [0x80, 0, ...u16(streamInfo.length)], streamInfo),
  );
  const samples = box(
    "stbl",
    box("stsd", zeros(4), u32(1), entry),
    box("stts", zeros(8)),
    box("stsc", zeros(8)),
    box("stsz", zeros(12)),
    box("stco", zeros(8)),
  );
  const media = box(
    "mdia",
    box("mdhd", zeros(12), timescale, zeros(4), [0x55, 0xc4], zeros(2)),
    box("hdlr", zeros(8), name("soun"), zeros(13)),
    box(
      "minf",
      box("smhd", zeros(8)),
      box("dinf", box("dref", zeros(4), u32(1), box("url ", u32(1)))),
      samples,
    ),
  );
  const track = box(
    "trak",
    box("tkhd", u32(3), zeros(8), TRACK, zeros(20), [1, 0, 0, 0], UNCHANGED, zeros(8)),
    media,
  );
  return joinBytes([
    box("ftyp", name("iso5"), u32(0), name("iso5mp41")),
    box(
      "moov",
      box("mvhd", zeros(12), timescale, zeros(4), u32(0x10000), [1, 0], zeros(10), UNCHANGED, [
        ...zeros(24),
        ...u32(2),
      ]),
      track,
      box("mvex", box("trex", zeros(4), TRACK, u32(1), zeros(12))),
    ),
  ]);
}

/** Frames that follow each other. Their time counts from the start of the Track. */
export function flacFragment(frames: readonly [FlacFrame, ...ReadonlyArray<FlacFrame>]): Bytes {
  const moof = (dataOffset: number) =>
    box(
      "moof",
      box("mfhd", zeros(4), u32(1)),
      box(
        "traf",
        // Positions count from the start of this box.
        box("tfhd", u32(0x020000), TRACK),
        box("tfdt", u32(0x01000000), u64(frames[0].firstSample)),
        box(
          "trun",
          u32(0x000301),
          u32(frames.length),
          u32(dataOffset),
          frames.flatMap(({ samples, bytes }) => [...u32(samples), ...u32(bytes.length)]),
        ),
      ),
    );
  const size = moof(0).length;
  return joinBytes([moof(size + 8), box("mdat", ...frames.map(({ bytes }) => bytes))]);
}
