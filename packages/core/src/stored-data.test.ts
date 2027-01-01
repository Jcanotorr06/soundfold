import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { makePretendStorage } from "./pretend-storage.ts";
import { openSpokenPlaces } from "./spoken-places.ts";
import { Storage, StorageFailure, type StorageService } from "./storage.ts";
import { openStoredData, type Upgrade } from "./stored-data.ts";

// Made-up versions, because nothing has been released yet. In the first, one record held both names.
const names = { area: "settings", key: "names" } as const;
const first = { area: "settings", key: "first" } as const;
const last = { area: "settings", key: "last" } as const;

const splitNames: Upgrade = (read) =>
  Effect.map(read(names), (both) => [
    { ...first, value: both?.split(" ")[0] },
    { ...last, value: both?.split(" ")[1] },
    { ...names, value: undefined },
  ]);
const shoutFirst: Upgrade = (read) =>
  Effect.map(read(first), (name) => [{ ...first, value: name?.toUpperCase() }]);

const open = (storage: StorageService, upgrades: ReadonlyArray<Upgrade>) =>
  openStoredData(upgrades).pipe(Effect.provideService(Storage, storage));

/** What version 1 leaves behind. */
const makeOldData = Effect.gen(function* () {
  const storage = yield* makePretendStorage;
  const version1 = yield* open(storage, []);
  yield* version1.write([
    { ...names, value: "Jane Austen" },
    { area: "places", key: "book", value: "42" },
  ]);
  return storage;
});

it.effect("data from an older version is upgraded once, and none of it is lost", () =>
  Effect.gen(function* () {
    const storage = yield* makeOldData;
    for (const upgrades of [[splitNames], [splitNames], [splitNames, shoutFirst]]) {
      yield* open(storage, upgrades);
    }
    const newest = yield* open(storage, [splitNames, shoutFirst]);
    expect(yield* newest.read(first)).toBe("JANE");
    expect(yield* newest.read(last)).toBe("Austen");
    expect(yield* newest.read(names)).toBeUndefined();
    expect(yield* newest.read({ area: "places", key: "book" })).toBe("42");
  }),
);

it.effect("an app killed during an upgrade carries on from the last finished step", () =>
  Effect.gen(function* () {
    const storage = yield* makeOldData;
    let writes = 0;
    const killedOnSecondWrite: StorageService = {
      ...storage,
      write: (changes) =>
        Effect.suspend(() => {
          writes += 1;
          return writes === 2
            ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
            : storage.write(changes);
        }),
    };
    yield* Effect.flip(open(killedOnSecondWrite, [splitNames, shoutFirst]));

    const again = yield* open(storage, [splitNames, shoutFirst]);
    expect(yield* again.read(first)).toBe("JANE");
    expect(yield* again.read(last)).toBe("Austen");
  }),
);

it.effect("new data starts at the newest version, so no upgrade touches it", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const newest = yield* open(storage, [shoutFirst]);
    yield* newest.write([{ ...first, value: "Jane" }]);
    expect(yield* (yield* open(storage, [shoutFirst])).read(first)).toBe("Jane");
  }),
);

it.effect("an older app leaves a newer version's data alone", () =>
  Effect.gen(function* () {
    const storage = yield* makeOldData;
    yield* open(storage, [splitNames]);
    expect(yield* Effect.flip(open(storage, []))).toMatchObject({ reason: "newer-version" });
  }),
);

it.effect("a version that is damaged costs only the library, which the servers have", () =>
  Effect.gen(function* () {
    const storage = yield* makeOldData;
    const library = { area: "library", key: "music" } as const;
    const edits = { area: "pending-edits", key: "favourites" } as const;
    yield* (yield* open(storage, [splitNames])).write([
      { ...library, value: "a copy" },
      { ...edits, value: "an edit" },
    ]);
    yield* storage.write([{ area: "format", key: "version", value: "?" }]);

    yield* open(storage, [splitNames]);
    const again = yield* open(storage, [splitNames]);
    expect(yield* again.read(library)).toBeUndefined();
    expect(yield* again.read(edits)).toBe("an edit");
    expect(yield* again.read(first)).toBe("Jane");
    yield* again.write([{ ...library, value: "a new copy" }]);
    expect(yield* again.read(library)).toBe("a new copy");
  }),
);

it.effect("Places in Books that an older version kept are still there", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const places = { area: "places", key: "books/places" } as const;
    const version = { area: "format", key: "version" } as const;
    const account = { address: "https://home.example", username: "Ana" };
    const place = { positionSeconds: 12, finished: false, leftAt: 5 };
    yield* storage.write([
      { ...version, value: "3" },
      { ...places, value: JSON.stringify([{ ...account, ...place, bookId: "tides", speed: 1.2 }]) },
    ]);
    const kept = yield* openSpokenPlaces(storage);
    expect(yield* kept.read).toBe(true);
    expect(kept.get(account, { kind: "book", id: "tides" })).toMatchObject({
      ...place,
      speed: 1.2,
    });
  }),
);

it.effect("what an older version kept as current is still current", () =>
  Effect.gen(function* () {
    const account = { address: "https://home.example", username: "Ana" };
    const spoken = { title: "Tides", durationSeconds: 60 };
    const book = { ...spoken, id: "tides", authors: [], narrators: [], series: [], chapters: [] };
    const show = { id: "signal", title: "Signal" };
    const episode = { ...spoken, id: "pilot", showId: show.id, show };
    for (const kept of [{ book: { ...book, updatedAt: 1 } }, { episode }]) {
      const storage = yield* makePretendStorage;
      yield* storage.write([
        { area: "format", key: "version", value: "4" },
        { area: "places", key: "books/current", value: JSON.stringify({ ...account, ...kept }) },
      ]);
      const places = yield* openSpokenPlaces(storage);
      yield* places.read;
      expect(places.current(account)).toEqual(Object.values(kept)[0]);
    }
  }),
);
