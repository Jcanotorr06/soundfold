import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { logOperation } from "./observability.ts";
import { lessAndLessOften } from "./retrying.ts";
import type { SourceDetails } from "./source-connection.ts";
import type { SourceEffect } from "./sources.ts";
import type { SourceKind } from "./storage.ts";

export class CoverUnavailable extends Data.TaggedError("CoverUnavailable")<{}> {}

/**
 * Where a client keeps the images of covers. It goes by the server's cover ID, which changes with the
 * picture, because the address can have a new password salt every time.
 */
export interface CoverStore {
  /** Gives a kept cover's address on this device, for a screen to show. */
  readonly find: (coverId: string) => Effect.Effect<string | undefined, CoverUnavailable>;
  /** Fetches the image, keeps it, and gives its address on this device. */
  readonly keep: (
    coverId: string,
    address: Redacted.Redacted,
  ) => Effect.Effect<string, CoverUnavailable>;
  /** Hears that an address is no longer needed. The image itself stays. */
  readonly release?: (address: string) => void;
}
/** Opens one account's covers, and drops those of any other. */
export type OpenCovers = (account: SourceDetails) => Effect.Effect<CoverStore, never, Scope.Scope>;

/** Enough to fill a screen soon, and few enough to leave the connection some room. */
const AT_ONCE = 6;

/** Finds covers by ID, on the device or else on the server, and remembers the last `most` addresses. */
export const makeCovers = Effect.fnUntraced(function* (
  kind: SourceKind,
  resolve: (coverId: string) => SourceEffect<Redacted.Redacted>,
  most = 400,
) {
  const turns = yield* Semaphore.make(AT_ONCE);
  const addresses = new Map<string, string>();
  let store: CoverStore | undefined;

  function remember(coverId: string, address: string) {
    // A map keeps its order, so putting the cover back makes it the newest.
    addresses.delete(coverId);
    addresses.set(coverId, address);
    const [oldest] = addresses;
    if (addresses.size <= most || !oldest) return;
    addresses.delete(oldest[0]);
    store?.release?.(oldest[1]);
  }

  /** The address of a cover that was loaded before, at once. */
  function shown(coverId: string) {
    const address = addresses.get(coverId);
    if (address !== undefined) remember(coverId, address);
    return address;
  }

  const attempt = Effect.fnUntraced(function* (coverId: string) {
    const known = shown(coverId);
    if (known !== undefined) return known;
    const opened = store;
    if (!opened) return yield* new CoverUnavailable();
    const address =
      (yield* opened.find(coverId)) ??
      (yield* Effect.mapError(resolve(coverId), () => new CoverUnavailable()).pipe(
        Effect.flatMap((remote) => opened.keep(coverId, remote)),
        Effect.timeoutOrElse({
          duration: "15 seconds",
          orElse: () => Effect.fail(new CoverUnavailable()),
        }),
        (fetching) => logOperation("server.cover", fetching),
        Effect.annotateLogs({ source: kind }),
      ));
    // Another screen may have asked for the same one, or another account may have signed in.
    const earlier = shown(coverId);
    if (earlier === undefined && store === opened) {
      remember(coverId, address);
      return address;
    }
    if (earlier !== address) opened.release?.(address);
    return earlier ?? (yield* new CoverUnavailable());
  });

  function forget() {
    for (const address of addresses.values()) store?.release?.(address);
    addresses.clear();
    store = undefined;
  }

  return {
    open: Effect.fnUntraced(function* (opening: Effect.Effect<CoverStore, never, Scope.Scope>) {
      forget();
      store = yield* opening;
    }),
    /** Shows none until an account's covers are opened. */
    forget,
    shown,
    /** Goes on trying until the cover is there. Interrupt it when nobody waits for it any more. */
    load: (coverId: string): Effect.Effect<string> =>
      turns.withPermit(attempt(coverId)).pipe(Effect.retry(lessAndLessOften), Effect.orDie),
  };
});

export const makePretendCovers = Effect.sync((): CoverStore => {
  const kept = new Map<string, string>();
  return {
    find: (coverId) => Effect.sync(() => kept.get(coverId)),
    keep: (coverId, remote) =>
      Effect.gen(function* () {
        if (Redacted.value(remote).endsWith(".txt")) return yield* new CoverUnavailable();
        const address = `fixture://kept/${coverId}`;
        kept.set(coverId, address);
        return address;
      }),
  };
});
