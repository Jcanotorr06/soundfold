import { audioReplyFailure, type PlaybackFile, PlayerFailure } from "@soundfold/core";
import * as Redacted from "effect/Redacted";
import { deviceFetch } from "../sources/device-fetch.ts";

/** Audiobookshelf converts into pieces of this many seconds. */
const PIECE_SECONDS = 6;
/**
 * How many more pieces must be there. Android loads 50 seconds ahead at once, and gives up on a piece that
 * isn't there. The server starts over at a piece that is more than 10 past the last one that it made.
 */
const PIECES_AHEAD = 9;
const AGAIN = 500;
/** The library waits 10 seconds for an address. */
const LONGEST = 8000;

const wait = (milliseconds: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      done();
    };
    const timer = setTimeout(finish, milliseconds);
    signal.addEventListener("abort", finish, { once: true });
  });

/** Whether a piece was made. Asking also makes the server go there, if it is far from it. */
async function isMade(file: PlaybackFile, piece: number, limit: number, signal: AbortSignal) {
  const request = new AbortController();
  const stop = () => request.abort();
  signal.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, limit);
  try {
    const address = Redacted.value(file.url).replace(/output\.m3u8$/u, `output-${piece}.ts`);
    const { status } = await deviceFetch(address, { credentials: "omit", signal: request.signal });
    if (status === 404) return false;
    const reason = audioReplyFailure(status, undefined);
    if (reason) throw reason;
    return true;
  } catch (error) {
    throw error instanceof PlayerFailure ? error : new PlayerFailure({ reason: "connection" });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    request.abort();
  }
}

/** Ends once enough of a conversion is there to play from a place, or with false after a while. */
export async function waitUntilConverted(
  file: PlaybackFile,
  seconds: number,
  signal: AbortSignal,
  onAnswer: () => void,
): Promise<boolean> {
  const last = Math.max(0, Math.ceil(file.durationSeconds / PIECE_SECONDS) - 1);
  const first = Math.min(last, Math.floor(seconds / PIECE_SECONDS));
  const until = performance.now() + LONGEST;
  // The nearest one first, so that the server goes there and not past it.
  const left = () => until - performance.now();
  for (const piece of new Set([first, Math.min(last, first + PIECES_AHEAD)])) {
    // oxlint-disable-next-line no-await-in-loop -- The second one matters only after the first.
    while (!(await isMade(file, piece, left(), signal))) {
      onAnswer();
      if (signal.aborted || left() < AGAIN) return false;
      // oxlint-disable-next-line no-await-in-loop -- It gives the server time.
      await wait(AGAIN, signal);
    }
  }
  return true;
}
