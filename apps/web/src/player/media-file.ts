import { PlayerFailure, type PlaybackFile } from "@soundfold/core";
import * as Redacted from "effect/Redacted";

import type { Bytes } from "./bytes.ts";

/** A server that sends nothing for this long counts as gone. */
const SILENT_SERVER = 10_000;

export const failure = (reason: PlayerFailure["reason"]) => new PlayerFailure({ reason });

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
  if (reply.status === 401 || reply.status === 403) throw failure("sign-in-required");
  if (reply.status === 404 || reply.status === 410) throw failure("media-missing");
  if (reply.status >= 500) throw failure("connection");
  if (!reply.ok) throw failure("unavailable");
  // Navidrome also answers "200 OK" when something went wrong, with a document that says what.
  if (/json|xml|^text\//u.test(reply.headers.get("content-type") ?? ""))
    throw failure("unavailable");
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
    const timer = setTimeout(() => request.abort(), SILENT_SERVER);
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
