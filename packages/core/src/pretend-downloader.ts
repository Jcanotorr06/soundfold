import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import type { DownloaderCheckFixture } from "./contract-checks.ts";
import { type DownloadEvent, DownloadFailure, type DownloaderService } from "./downloader.ts";
import type { PlaybackFile } from "./player.ts";

const fixtureFile = (name: string): PlaybackFile => ({
  url: Redacted.make(`fixture://${name}`),
  durationSeconds: 30,
});

const addressOf = (key: string) => Redacted.make(`file://${key}`);

/** Every file has the same length, which the test sets. */
export const makePretendDownloader = Effect.fnUntraced(function* (
  fileBytes: number,
  capacityBytes: number,
) {
  const events = yield* PubSub.unbounded<DownloadEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  const files = new Map<string, number>();
  const beginnings: number[] = [];
  let used = 0;
  /** Counts along, because a test can have thousands of files. */
  const setBytes = (key: string, bytes: number) => {
    used += bytes - (files.get(key) ?? 0);
    files.set(key, bytes);
  };
  const removeFile = (key: string) => {
    used -= files.get(key) ?? 0;
    files.delete(key);
  };
  const lostPartway = fixtureFile("lost-partway");
  const missing = fixtureFile("missing");
  const errorDocument = fixtureFile("error-document");
  const empty = fixtureFile("empty");
  let isRunning = false;

  const downloader: DownloaderService = {
    keepRunning: (work) =>
      Effect.suspend(() => {
        const begins = work !== undefined && !isRunning;
        isRunning = work !== undefined;
        return begins ? Effect.asVoid(PubSub.publish(events, { type: "running" })) : Effect.void;
      }),
    transfer: (key, file) =>
      Effect.gen(function* () {
        if (file === missing) return yield* new DownloadFailure({ reason: "missing" });
        if (file === errorDocument || file === empty)
          return yield* new DownloadFailure({ reason: "unavailable" });
        const kept = files.get(key) ?? 0;
        if (kept === fileBytes) return addressOf(key);
        if (used - kept + fileBytes > capacityBytes) {
          return yield* new DownloadFailure({ reason: "space" });
        }
        const isLost = file === lostPartway && beginnings.length === 0;
        if (file === lostPartway) beginnings.push(kept);
        const receivedBytes = isLost ? fileBytes / 2 : fileBytes;
        setBytes(key, receivedBytes);
        yield* PubSub.publish(events, {
          type: "progress",
          key,
          receivedBytes,
          totalBytes: fileBytes,
        });
        if (isLost) return yield* new DownloadFailure({ reason: "connection" });
        return addressOf(key);
      }),
    files: Effect.sync(() =>
      Array.from(files, ([key, bytes]) => ({
        key,
        ...(bytes === fileBytes && { url: addressOf(key) }),
      })),
    ),
    bytesOf: (key) => Effect.sync(() => files.get(key) ?? 0),
    remove: (key) => Effect.sync(() => removeFile(key)),
    spaceUsedBytes: Effect.sync(() => used),
    spaceLeftBytes: Effect.sync(() => capacityBytes - used),
    hasAllowedNetwork: Effect.succeed(true),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  };
  const fixture: DownloaderCheckFixture = {
    file: fixtureFile("audio"),
    lostPartway,
    missing,
    errorDocument,
    empty,
    bytes: fileBytes,
    beginnings: Effect.succeed(beginnings),
  };
  return {
    downloader,
    fixture,
    /** So much of a file is there now. */
    arrive: (key: string, receivedBytes: number, totalBytes?: number) =>
      Effect.suspend(() => {
        setBytes(key, receivedBytes);
        const total = totalBytes === undefined ? {} : { totalBytes };
        return PubSub.publish(events, { type: "progress", key, receivedBytes, ...total });
      }).pipe(Effect.asVoid),
    /** As after the allowed network was gone. */
    tellRunning: Effect.asVoid(PubSub.publish(events, { type: "running" })),
  };
});
