import { PlayerFailure } from "@soundfold/core";
import { expect, test } from "vite-plus/test";

import { flacOf } from "../journeys/made-up-audio.ts";
import { readFlacTrack } from "../src/player/flac-track.ts";

const RATE = 16_000;
const SECONDS = 40;

/** Noise, with a whole frame header now and then that belongs to no frame. */
function samples() {
  // Its number says that it starts at 0, and its checksum fits.
  const header = flacOf(new Int16Array(4096)).subarray(42, 50);
  let state = 1;
  const bytes = Buffer.alloc(RATE * SECONDS * 2);
  for (let index = 0; index < bytes.length; index++) {
    state = (state * 48_271) % 2_147_483_647;
    bytes[index] = state & 255;
  }
  for (let at = 1000; at < bytes.length - 10; at += 50_000) bytes.set(header, at);
  return Int16Array.from({ length: bytes.length / 2 }, (_, index) => bytes.readInt16BE(index * 2));
}

const file = new Uint8Array(flacOf(samples()));

/** Reads the file in pieces of one size. The connection drops at some of them. */
async function read(
  from: number,
  piece: number,
  options: { dropsAt?: ReadonlyArray<number>; ranges?: false },
) {
  let pieces = 0;
  let bytesRead = 0;
  const open = async (byte: number) => {
    const start = options.ranges === false ? 0 : byte;
    let at = start;
    return {
      start,
      size: options.ranges === false ? undefined : file.length,
      close: () => {},
      read: async () => {
        if (options.dropsAt?.includes(pieces++)) throw new PlayerFailure({ reason: "connection" });
        const bytes = file.slice(at, at + piece);
        at += bytes.length;
        bytesRead += bytes.length;
        return bytes.length > 0 ? bytes : undefined;
      },
    };
  };
  const reach = async <A>(work: () => Promise<A>): Promise<A> => work().catch(() => reach(work));
  const frames = [];
  for await (const part of readFlacTrack(open, reach, from)) frames.push(...part.frames);
  return { frames, bytesRead };
}

for (const piece of [7001, 65_536, file.length]) {
  test(`splits a file that arrives in pieces of ${piece} bytes`, async () => {
    const { frames } = await read(0, piece, {});
    // Everything after the 42 bytes that describe the file belongs to a frame, once.
    expect(Buffer.concat(frames.map(({ bytes }) => bytes)).equals(file.subarray(42))).toBe(true);
    expect(frames.map(({ firstSample }) => firstSample)).toEqual(
      frames.map((_, index) => index * 4096),
    );
  });

  test(`starts at a position, in pieces of ${piece} bytes`, async () => {
    const positions = [1, 12.3, 39.9, SECONDS];
    const reads = await Promise.all(positions.map((position) => read(position, piece, {})));
    for (const [index, { frames }] of reads.entries()) {
      const [first] = frames;
      const wanted = Math.min(positions[index] ?? 0, SECONDS - 0.1) * RATE;
      expect(first?.firstSample).toBeLessThanOrEqual(wanted);
      expect((first?.firstSample ?? 0) + (first?.samples ?? 0)).toBeGreaterThan(wanted);
      expect(frames.at(-1)?.firstSample).toBe(Math.floor((RATE * SECONDS) / 4096) * 4096);
    }
  });
}

test("jumps without reading everything before", async () => {
  const { bytesRead } = await read(30, 8192, {});
  expect(bytesRead).toBeLessThan(file.length / 2);
});

test("carries on from the same byte after a dropped connection", async () => {
  const whole = await read(0, 7001, {});
  const dropped = await read(0, 7001, { dropsAt: [0, 5, 6, 90] });
  expect(dropped.frames).toEqual(whole.frames);
  // A server that can't start in the middle, as with a conversion, sends the beginning again.
  const converted = await read(0, 7001, { dropsAt: [150], ranges: false });
  expect(converted.frames).toEqual(whole.frames);
});
