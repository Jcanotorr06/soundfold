import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { logProblem } from "./observability.ts";
import { Storage, StorageFailure, type StorageChange, type StorageService } from "./storage.ts";

/** Says what to change in data that one version left, so that the next one can use it. */
export type Upgrade = (
  read: StorageService["read"],
) => Effect.Effect<ReadonlyArray<StorageChange>, StorageFailure>;

const MUSIC = { area: "library", key: "music" } as const;
const MusicHead = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/**
 * Version 2 keeps the genres of albums and when each Track was played. The copy can be used as it is,
 * and without the time of its last scan it is read from the server again.
 */
const readMusicAgain: Upgrade = (read) =>
  Effect.map(read(MUSIC), (stored) =>
    Option.match(Schema.decodeUnknownOption(MusicHead)(stored), {
      onNone: () => [],
      // JSON leaves out what is undefined.
      onSome: (head) => [{ ...MUSIC, value: JSON.stringify({ ...head, scannedAt: undefined }) }],
    }),
  );

/** Version 3 can carry unsent Book progress in existing Place records. Older apps must leave it alone. */
const keepUnsentBookProgress: Upgrade = () => Effect.succeed([]);

const PLACES = { area: "places", key: "books/places" } as const;
const Places = Schema.fromJsonString(Schema.Array(Schema.Record(Schema.String, Schema.Unknown)));

/** Version 4 also keeps the Places in Episodes, so each one says what it is in. */
const saySpokenItem: Upgrade = (read) =>
  Effect.map(read(PLACES), (stored) =>
    Option.match(Schema.decodeUnknownOption(Places)(stored), {
      onNone: () => [],
      onSome: (places) => [
        {
          ...PLACES,
          value: JSON.stringify(
            places.map(({ bookId, ...place }) => ({
              ...place,
              item: { kind: "book", id: bookId },
            })),
          ),
        },
      ],
    }),
  );

const CURRENT = { area: "places", key: "books/current" } as const;
const Current = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** Version 5 keeps the last Book and the last Episode, and which Medium was played latest. */
const keepParked: Upgrade = (read) =>
  Effect.map(read(CURRENT), (stored) =>
    Option.match(Schema.decodeUnknownOption(Current)(stored), {
      onNone: () => [],
      onSome: (current) => [
        {
          ...CURRENT,
          value: JSON.stringify({
            ...current,
            latest: ["book" in current ? "audiobook" : "podcast"],
          }),
        },
      ],
    }),
  );

/** Version 6 can carry a Dismissal that the server doesn't have yet. Older apps would drop it. */
const keepUnsentDismissals: Upgrade = () => Effect.succeed([]);

/** Version 7 keeps which of the server's libraries an album or a Track is in. */
const readMusicLibraries = readMusicAgain;

/**
 * From version 1 to 2, from 2 to 3, and so on. When a new version of Soundfold stores something another
 * way, add a step at the end. Never change one that was released.
 */
const upgrades: ReadonlyArray<Upgrade> = [
  readMusicAgain,
  keepUnsentBookProgress,
  saySpokenItem,
  keepParked,
  keepUnsentDismissals,
  readMusicLibraries,
];

const VERSION = { area: "format", key: "version" } as const;

/** Upgrades what an older version of Soundfold stored, then gives the storage to use. */
export const openStoredData = Effect.fnUntraced(function* (
  steps: ReadonlyArray<Upgrade> = upgrades,
) {
  const storage = yield* Storage;
  const newest = steps.length + 1;
  // Goes along with every write. A browser can clear its storage at any time, and what is written after
  // that needs a version too.
  const writeAs = (version: number, changes: ReadonlyArray<StorageChange>) =>
    storage.write([...changes, { ...VERSION, value: String(version) }]);

  /**
   * What is stored could be of any version. The library can be read from the servers again. The rest can't,
   * so it stays, and whatever uses a record checks it.
   */
  const startAgain = Effect.gen(function* () {
    yield* logProblem("storage.version", { error: new StorageFailure({ reason: "damaged" }) });
    const keys = yield* storage.keys("library");
    yield* writeAs(
      newest,
      keys.map((key) => ({ area: "library", key, value: undefined })),
    );
    return newest;
  });

  const stored = yield* storage.read(VERSION);
  let version = stored === undefined ? newest : Number(stored);
  if (!Number.isInteger(version) || version < 1) version = yield* startAgain;
  if (version > newest) return yield* new StorageFailure({ reason: "newer-version" });
  for (const [index, step] of steps.slice(version - 1).entries()) {
    // Each step and its version are saved together, so an app that is killed carries on from there.
    yield* writeAs(version + index + 1, yield* step(storage.read));
  }
  return {
    read: storage.read,
    keys: storage.keys,
    write: (changes) => writeAs(newest, changes),
  } satisfies StorageService;
});
