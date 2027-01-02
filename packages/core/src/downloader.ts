import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { PlaybackFile } from "./player.ts";

export class DownloadFailure extends Data.TaggedError("DownloadFailure")<{
  readonly reason:
    | "space"
    | "connection"
    /** There is none, or only cellular while that isn't allowed. A `running` event follows once there is. */
    | "no-allowed-network"
    | "missing"
    | "sign-in-required"
    | "unavailable";
}> {}

/** What is left to move, which the system can show while the app is closed. */
export type DownloadWork = {
  readonly finished: number;
  readonly total: number;
  readonly overCellular: boolean;
};

export type DownloadEvent =
  | {
      readonly type: "progress";
      readonly key: string;
      readonly receivedBytes: number;
      /** Unknown for a conversion, for example. */
      readonly totalBytes?: number;
    }
  /**
   * The system lets the app run for its Downloads. It can come again: after the allowed network was gone,
   * or after the system took a break. Transfers that failed in between can then be tried again.
   */
  | { readonly type: "running" };

export type DownloadedFile = {
  readonly key: string;
  /** Where the file is on the device. Missing until all of it has arrived. */
  readonly url?: Redacted.Redacted;
};

export interface DownloaderService {
  /**
   * Asks the system to keep the app running until `work` is undefined, and to start the app again if it
   * was killed. After such a start, call this again and hand over the unfinished files. Call it for each
   * change, and when the app comes to the foreground, where the system allows more.
   */
  readonly keepRunning: (work: DownloadWork | undefined) => Effect.Effect<void>;
  /**
   * Moves one file, once. It carries on from what an earlier attempt with this key left, as long as the
   * server still has the same file. What arrived also stays after a failure or an interruption. The caller
   * looks up the address just before, and decides whether to try again. It gives where the file now is.
   * A minute without data counts as a lost connection.
   */
  readonly transfer: (
    key: string,
    file: PlaybackFile,
  ) => Effect.Effect<Redacted.Redacted, DownloadFailure>;
  /** Every file that is there, also what an unfinished transfer left, and whatever an earlier run left. */
  readonly files: Effect.Effect<ReadonlyArray<DownloadedFile>, DownloadFailure>;
  /** How much of a file is there, whole or not. */
  readonly bytesOf: (key: string) => Effect.Effect<number, DownloadFailure>;
  /** Removes the file and what an unfinished transfer left. */
  readonly remove: (key: string) => Effect.Effect<void, DownloadFailure>;
  /** Counts unfinished files too. */
  readonly spaceUsedBytes: Effect.Effect<number, DownloadFailure>;
  /** How much more fits before the system reports low storage. It is below 0 while it does. */
  readonly spaceLeftBytes: Effect.Effect<number, DownloadFailure>;
  /** Whether there is a network that the latest `keepRunning` allows. Without any, cellular isn't allowed. */
  readonly hasAllowedNetwork: Effect.Effect<boolean>;
  readonly observe: Effect.Effect<Stream.Stream<DownloadEvent>, never, Scope.Scope>;
}
export const Downloader = Context.Service<DownloaderService>("@soundfold/core/Downloader");
