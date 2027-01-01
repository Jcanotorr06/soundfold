import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { makePretendStorage } from "./pretend-storage.ts";
import { openRecoverableStorage } from "./recoverable-storage.ts";
import {
  StorageFailure,
  type StorageArea,
  type StorageKey,
  type StorageService,
} from "./storage.ts";

const damaged = Effect.fail(new StorageFailure({ reason: "damaged" }));
const place = { area: "places", key: "books/places" } as const;
const edit = { area: "pending-edits", key: "favourites" } as const;
const theme = { area: "settings", key: "theme" } as const;
const album = { area: "library", key: "music/albums/0" } as const;

/** A database file whose parts can be damaged. */
const makeFile = Effect.gen(function* () {
  let records = yield* makePretendStorage;
  const file = {
    /** Not even a database any more. */
    isBroken: false,
    damagedAreas: new Set<StorageArea>(),
    damagedKeys: new Set<string>(),
    isStuck: false,
    /** Nothing can be written after it was removed. */
    isFull: false,
    removals: 0,
    opened: 0,
    lost: 0,
  };
  const open = Effect.gen(function* () {
    if (file.isBroken) return yield* damaged;
    yield* Effect.acquireRelease(
      Effect.sync(() => (file.opened += 1)),
      () => Effect.sync(() => (file.opened -= 1)),
    );
    const isDamaged = ({ area, key }: StorageKey) =>
      file.damagedAreas.has(area) || file.damagedKeys.has(key);
    const inner = records;
    return {
      read: (at) => (isDamaged(at) ? damaged : inner.read(at)),
      keys: (area) => (file.damagedAreas.has(area) ? damaged : inner.keys(area)),
      write: (changes) => (changes.some(isDamaged) ? damaged : inner.write(changes)),
    } satisfies StorageService;
  });
  const remove = Effect.gen(function* () {
    expect(file.opened).toBe(0);
    file.removals += 1;
    records = yield* makePretendStorage;
    if (file.isFull) file.damagedKeys.add(theme.key);
    if (file.isStuck) return;
    file.isBroken = false;
    file.damagedAreas.clear();
    if (!file.isFull) file.damagedKeys.clear();
  });
  const start = openRecoverableStorage(
    { open, remove },
    Effect.sync(() => (file.lost += 1)),
  );
  return { file, start };
});

const fill = (storage: StorageService) =>
  storage.write([
    { ...place, value: "a Place" },
    { ...edit, value: "an edit" },
    { ...theme, value: "dark" },
    { ...album, value: "an album" },
  ]);

it.effect("a file that is no database any more is begun again, and that is told once", () =>
  Effect.gen(function* () {
    const { file, start } = yield* makeFile;
    file.isBroken = true;
    const storage = yield* start;
    expect(yield* storage.read(place)).toBeUndefined();
    yield* fill(storage);
    expect(yield* storage.read(place)).toBe("a Place");
    expect(file).toMatchObject({ removals: 1, lost: 1 });
  }).pipe(Effect.scoped),
);

it.effect("a library that is damaged goes, and the rest stays without a word", () =>
  Effect.gen(function* () {
    const { file, start } = yield* makeFile;
    const storage = yield* start;
    yield* fill(storage);
    file.damagedAreas.add("library");
    expect(yield* storage.read(album)).toBeUndefined();
    expect(yield* storage.read(place)).toBe("a Place");
    expect(yield* storage.read(edit)).toBe("an edit");
    expect(yield* storage.read(theme)).toBe("dark");
    yield* storage.write([{ ...album, value: "a new album" }]);
    expect(yield* storage.read(album)).toBe("a new album");
    expect(file).toMatchObject({ removals: 1, lost: 0, opened: 1 });
  }).pipe(Effect.scoped),
);

it.effect("lost Places or edits are told, and what can still be read stays", () =>
  Effect.gen(function* () {
    for (const key of [place.key, edit.key]) {
      const { file, start } = yield* makeFile;
      const storage = yield* start;
      yield* fill(storage);
      file.damagedKeys.add(key);
      yield* storage.write([{ area: "places", key, value: "found while writing" }]);
      expect(yield* storage.read(theme)).toBe("dark");
      expect(file).toMatchObject({ removals: 1, lost: 1 });
    }
  }).pipe(Effect.scoped),
);

it.effect("what is lost because the new file can't be written is told too", () =>
  Effect.gen(function* () {
    for (const damagedKey of [album.key, edit.key]) {
      const { file, start } = yield* makeFile;
      const storage = yield* start;
      yield* fill(storage);
      file.damagedKeys.add(damagedKey);
      file.isFull = true;
      yield* Effect.flip(storage.read({ area: "places", key: damagedKey }));
      expect(file).toMatchObject({ removals: 1, lost: 1 });
    }
  }).pipe(Effect.scoped),
);

it.effect("a device where it stays damaged isn't rebuilt over and over", () =>
  Effect.gen(function* () {
    const { file, start } = yield* makeFile;
    const storage = yield* start;
    yield* fill(storage);
    file.isStuck = true;
    file.damagedAreas.add("library");
    expect((yield* Effect.flip(storage.read(album))).reason).toBe("damaged");
    expect((yield* Effect.flip(storage.read(album))).reason).toBe("damaged");
    expect(yield* storage.read(place)).toBe("a Place");
    expect(file.removals).toBe(1);
  }).pipe(Effect.scoped),
);

it.effect("storage that is only refused isn't touched", () =>
  Effect.gen(function* () {
    const { file } = yield* makeFile;
    const refused = Effect.fail(new StorageFailure({ reason: "unavailable" }));
    const start = openRecoverableStorage(
      { open: refused, remove: Effect.sync(() => (file.removals += 1)) },
      Effect.void,
    );
    expect((yield* Effect.flip(start)).reason).toBe("unavailable");
    expect(file.removals).toBe(0);
  }).pipe(Effect.scoped),
);
