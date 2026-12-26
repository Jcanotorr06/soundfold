import { makeFlacReader, type FlacFormat, type FlacFrame } from "./flac.ts";
import { failure, type OpenFile } from "./media-file.ts";

export interface FlacPart {
  readonly format: FlacFormat;
  readonly frames: readonly [FlacFrame, ...ReadonlyArray<FlacFrame>];
}

interface Spot {
  readonly byte: number;
  readonly seconds: number;
}

/** How far before the asked position a search may land. The rest is read and thrown away. */
const CLOSE_ENOUGH = 3;
const MOST_SEARCHES = 8;

/**
 * Reads a FLAC file from a position on. `open` opens it at a byte. `reach` goes on trying while the
 * connection is down, so that a dropped connection carries on from the byte it stopped at.
 */
export async function* readFlacTrack(
  open: (from: number) => Promise<OpenFile>,
  reach: <A>(work: () => Promise<A>) => Promise<A>,
  positionSeconds: number,
): AsyncGenerator<FlacPart, void> {
  let file: OpenFile | undefined;
  let size: number | undefined;
  /** The next byte to read, and the byte that the open file is at. */
  let at = 0;
  let passed = 0;

  function moveTo(byte: number) {
    file?.close();
    file = undefined;
    at = byte;
  }

  const readBytes = () =>
    reach(async () => {
      try {
        if (!file) {
          file = await open(at);
          // A server that can't start at a byte starts from the beginning.
          passed = file.start;
        }
        const bytes = await file.read();
        size ??= file.size;
        if (!bytes) return undefined;
        const unread = bytes.subarray(Math.max(0, at - passed));
        passed += bytes.length;
        at += unread.length;
        return unread;
      } catch (error) {
        moveTo(at);
        throw error;
      }
    });

  /** The rest of the file. Stopping early leaves it where it is. */
  async function* rest() {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- The bytes of a file arrive one after another.
      const bytes = await readBytes();
      if (!bytes) return;
      yield bytes;
    }
  }

  /** Looks for a position by where it should be if every second took as many bytes. */
  async function search(
    format: FlacFormat,
    wanted: number,
    low: Spot,
    high: Spot,
    tries: number,
  ): Promise<{ reader: ReturnType<typeof makeFlacReader>; frames: ReadonlyArray<FlacFrame> }> {
    const share = (wanted - 1 - low.seconds) / (high.seconds - low.seconds);
    const byte = Math.floor(low.byte + Math.max(0, share) * (high.byte - low.byte));
    const reader = makeFlacReader(format);
    if (tries === 0 || byte <= low.byte) {
      moveTo(low.byte);
      return { reader, frames: [] };
    }
    moveTo(byte);
    let frames: ReadonlyArray<FlacFrame> = [];
    for await (const bytes of rest()) {
      frames = reader.push(bytes);
      if (frames.length > 0) break;
    }
    const [first] = frames;
    if (!first) return search(format, wanted, low, { ...high, byte }, tries - 1);
    const spot = { byte, seconds: first.firstSample / format.sampleRate };
    if (spot.seconds > wanted) return search(format, wanted, low, spot, tries - 1);
    if (wanted - spot.seconds <= CLOSE_ENOUGH) return { reader, frames };
    return search(format, wanted, spot, high, tries - 1);
  }

  try {
    let reader = makeFlacReader();
    let frames: ReadonlyArray<FlacFrame> = [];
    for await (const bytes of rest()) {
      frames = reader.push(bytes);
      if (reader.format || reader.notFlac) break;
    }
    const { format } = reader;
    if (!format) throw failure("unsupported-media");
    const length = format.totalSamples / format.sampleRate;
    // At the very end there would be nothing left to play.
    const wanted = length > 0 ? Math.min(positionSeconds, length - 0.1) : positionSeconds;
    const read = frames.at(-1);
    const isNear = wanted - (read?.firstSample ?? 0) / format.sampleRate <= CLOSE_ENOUGH;
    if (size !== undefined && length > 0 && !isNear) {
      const low = { byte: reader.audioStart, seconds: 0 };
      const high = { byte: size, seconds: length };
      ({ reader, frames } = await search(format, wanted, low, high, MOST_SEARCHES));
    }

    const isWanted = ({ firstSample, samples }: FlacFrame) =>
      firstSample + samples > wanted * format.sampleRate;
    const [first, ...others] = frames.filter(isWanted);
    if (first) yield { format, frames: [first, ...others] };
    for await (const bytes of rest()) {
      const [next, ...following] = reader.push(bytes).filter(isWanted);
      if (next) yield { format, frames: [next, ...following] };
    }
    const [last, ...remaining] = reader.end();
    if (last) yield { format, frames: [last, ...remaining] };
  } finally {
    file?.close();
  }
}
