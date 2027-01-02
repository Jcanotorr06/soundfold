import * as Effect from "effect/Effect";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { DownloaderService } from "./downloader.ts";
import { logProblem } from "./observability.ts";
import { GIGABYTE, type Settings } from "./settings.ts";

/** What there isn't enough of: what the listener gave Downloads, or what the device has. */
export interface MissingRoom {
  readonly of: "limit" | "device";
  /** How much has to be freed, at least. */
  readonly bytes: number;
}

interface Room {
  /** How much all Downloads take, unfinished ones included. */
  readonly usedBytes: number;
  readonly limitBytes: number;
  /** How much more the device takes before it is low on storage. */
  readonly leftBytes: number;
}

/** Knows what still fits, for both Sources together. docs/downloads.md */
export const makeRoom = Effect.fnUntraced(function* (
  downloader: Pick<DownloaderService, "spaceUsedBytes" | "spaceLeftBytes">,
  settings: Pick<StoreApi<Pick<Settings, "downloadsLimitGigabytes">>, "getState" | "subscribe">,
) {
  const limitBytes = () => settings.getState().downloadsLimitGigabytes * GIGABYTE;
  const store = createStore((): Room => ({
    usedBytes: 0,
    limitBytes: limitBytes(),
    leftBytes: Infinity,
  }));
  yield* Effect.acquireRelease(
    Effect.sync(() => settings.subscribe(() => store.setState({ limitBytes: limitBytes() }))),
    (stop) => Effect.sync(stop),
  );
  /** Without an answer, the Downloader still says when a file doesn't fit. */
  const readLeft = Effect.catch(downloader.spaceLeftBytes, (error) =>
    Effect.as(logProblem("download.space", { error }), Infinity),
  );
  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** Looks again how much is used and left. */
    measure: Effect.gen(function* () {
      const usedBytes = yield* Effect.catch(downloader.spaceUsedBytes, (error) =>
        Effect.as(logProblem("download.space", { error }), store.getState().usedBytes),
      );
      store.setState({ usedBytes, leftBytes: yield* readLeft });
    }),
    /** The same while a file arrives, when how much is used is known already. */
    arrived: (usedBytes: number) =>
      Effect.map(readLeft, (leftBytes) => store.setState({ usedBytes, leftBytes })),
    /** What is missing for so many more bytes, if anything is. */
    missingFor: (bytes: number): MissingRoom | undefined => {
      const room = store.getState();
      const ofLimit = room.usedBytes + bytes - room.limitBytes;
      const ofDevice = bytes - room.leftBytes;
      if (ofLimit <= 0 && ofDevice <= 0) return undefined;
      // Removing that many bytes of Downloads is then enough for both.
      return ofDevice > ofLimit
        ? { of: "device", bytes: ofDevice }
        : { of: "limit", bytes: ofLimit };
    },
  };
});
export type DownloadRoom = Effect.Success<ReturnType<typeof makeRoom>>;
