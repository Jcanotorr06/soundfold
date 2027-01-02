import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { SourceKind, StorageArea, StorageKey, StorageService } from "./storage.ts";

/** How the keys of each Source's records begin, or else the lists that they begin with as JSON. */
const beginnings: Readonly<Record<SourceKind, RegExp>> = {
  music: /^(?:music(?:\/|$)|\["(?:favourites|playlists|plays|downloads)",)/u,
  "books-and-shows": /^(?:(?:books|shows)(?:\/|$)|\["(?:bookmarks|up-next|spoken-downloads)",)/u,
};
/** Where a Source's own data is. Settings stay, and the diagnostics record removes its entries itself. */
const areas: ReadonlyArray<StorageArea> = ["library", "places", "pending-edits", "downloads"];

/**
 * The part of the device's storage that holds one Source's data. After it is erased, nothing can be written
 * to it until it is used again, so that work which is still ending leaves nothing behind.
 */
export const makeSourceStorage = Effect.fnUntraced(function* (
  kind: SourceKind,
  storage: StorageService,
) {
  const lock = yield* Semaphore.make(1);
  let isErased = false;
  return {
    storage: {
      read: storage.read,
      keys: storage.keys,
      write: (changes) =>
        lock.withPermit(Effect.suspend(() => (isErased ? Effect.void : storage.write(changes)))),
    } satisfies StorageService,
    /** Removes all of it, also what other accounts left, and these records along with it. */
    erase: (others: ReadonlyArray<StorageKey>) =>
      lock.withPermit(
        Effect.gen(function* () {
          const own = yield* Effect.forEach(areas, (area) =>
            Effect.map(storage.keys(area), (keys) =>
              keys.filter((key) => beginnings[kind].test(key)).map((key) => ({ area, key })),
            ),
          );
          yield* storage.write(
            [...own.flat(), ...others].map(({ area, key }) => ({ area, key, value: undefined })),
          );
          isErased = true;
        }),
      ),
    use: () => {
      isErased = false;
    },
  };
});
