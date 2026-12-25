import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type { PlaybackFile } from "./player.ts";

export class DownloadFailure extends Data.TaggedError("DownloadFailure")<{
  readonly reason: "space" | "connection" | "missing" | "unavailable";
}> {}

export interface DownloaderService {
  /** The caller chooses the destination key and owns the transfer fiber. */
  readonly transfer: (key: string, file: PlaybackFile) => Effect.Effect<void, DownloadFailure>;
  readonly remove: (key: string) => Effect.Effect<void, DownloadFailure>;
  readonly spaceUsedBytes: Effect.Effect<number, DownloadFailure>;
}
export const Downloader = Context.Service<DownloaderService>("@soundfold/core/Downloader");

/** Fixture byte counts are configured by the test, independent of audio duration. */
export function makePretendDownloader(fixtureBytes: number, capacityBytes: number) {
  return Effect.sync(() => {
    const files = new Map<string, number>();
    function spaceUsed() {
      let used = 0;
      for (const bytes of files.values()) used += bytes;
      return used;
    }
    return {
      transfer: (key) =>
        Effect.suspend(() => {
          if (spaceUsed() - (files.get(key) ?? 0) + fixtureBytes > capacityBytes) {
            return Effect.fail(new DownloadFailure({ reason: "space" }));
          }
          files.set(key, fixtureBytes);
          return Effect.void;
        }),
      remove: (key) =>
        Effect.sync(() => {
          files.delete(key);
        }),
      spaceUsedBytes: Effect.sync(spaceUsed),
    } satisfies DownloaderService;
  });
}
