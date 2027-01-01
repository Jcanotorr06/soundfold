import {
  audioReplyFailure,
  type PlaybackFile,
  playerFailure,
  silenceLimits,
} from "@soundfold/core";
import * as Redacted from "effect/Redacted";

import type { Bytes } from "./bytes.ts";

export const failure = playerFailure;
/** What the browser or a library said, for the diagnostics record. */
export const messageOf = (error: unknown) => (error instanceof Error ? error.message : undefined);

export interface OpenFile {
  /** The byte it starts at. This is 0 when the server can't start elsewhere, as with a conversion. */
  readonly start: number;
  /** Missing when the server doesn't know, as with a conversion. */
  readonly size: number | undefined;
  /** Gives nothing at the end of the file. */
  readonly read: () => Promise<Bytes | undefined>;
  readonly close: () => void;
}

function check(reply: Response) {
  const problem = audioReplyFailure(reply.status, reply.headers.get("content-type"));
  if (problem) throw problem;
}

/** Fetches a file from a byte on. Each failure is a PlayerFailure, except when the signal stops it. */
export async function openFile(
  file: PlaybackFile,
  from: number,
  signal: AbortSignal,
): Promise<OpenFile> {
  const request = new AbortController();
  const stop = () => request.abort(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener("abort", stop, { once: true });
  function close() {
    signal.removeEventListener("abort", stop);
    request.abort();
  }

  async function inTime<A>(work: Promise<A>): Promise<A> {
    const timer = setTimeout(() => request.abort(), silenceLimits.server);
    try {
      return await work;
    } catch {
      signal.throwIfAborted();
      close();
      throw failure("connection");
    } finally {
      clearTimeout(timer);
    }
  }

  const reply = await inTime(
    fetch(Redacted.value(file.url), {
      headers: {
        ...(file.headers && Redacted.value(file.headers)),
        ...(from > 0 ? { range: `bytes=${from}-` } : {}),
      },
      signal: request.signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    }),
  );
  try {
    check(reply);
  } catch (error) {
    close();
    throw error;
  }
  const start = reply.status === 206 ? from : 0;
  const length = Number(reply.headers.get("content-length") ?? 0);
  const body = reply.body?.getReader();
  return {
    start,
    size: length > 0 ? start + length : undefined,
    read: async () => {
      const part = body && (await inTime(body.read()));
      if (part && !part.done) return part.value;
      close();
      return undefined;
    },
    close,
  };
}

/** Keeps the byte cursor through a failed request, including on servers that ignore ranges. */
export function readFileBytes(
  open: (from: number) => Promise<OpenFile>,
  reach: <A>(work: () => Promise<A>) => Promise<A>,
) {
  let file: OpenFile | undefined;
  let size: number | undefined;
  let at = 0;
  let passed = 0;

  function moveTo(byte: number) {
    file?.close();
    file = undefined;
    at = byte;
  }

  const read = () =>
    reach(async () => {
      try {
        if (!file) {
          file = await open(at);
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

  return {
    read,
    moveTo,
    get size() {
      return size;
    },
    close: () => moveTo(at),
  };
}
