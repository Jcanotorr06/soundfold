import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { StorageKey, StorageService } from "./storage.ts";

/** One atomic record keeps the confirmed state and the edits that still need to be sent together. */
export const openEditJournal = Effect.fnUntraced(function* <Snapshot>(
  storage: StorageService,
  key: StorageKey,
  decode: (saved: string | undefined) => Snapshot,
  publish: (snapshot: Snapshot) => void,
) {
  const lock = yield* Semaphore.make(1);
  let snapshot = decode(yield* storage.read(key));
  publish(snapshot);

  return {
    read: () => snapshot,
    change: (update: (before: Snapshot) => Snapshot) =>
      lock.withPermit(
        Effect.gen(function* () {
          const after = update(snapshot);
          if (after === snapshot) return;
          yield* storage.write([{ ...key, value: JSON.stringify(after) }]);
          snapshot = after;
          publish(after);
        }).pipe(Effect.uninterruptible),
      ),
  };
});
