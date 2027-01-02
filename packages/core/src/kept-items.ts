import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { StorageChange, StorageKey, StorageService } from "./storage.ts";

/**
 * One kind of item from the library copy, in memory. In storage, the items share numbered records, so
 * that a change to one of them rewrites only its own record.
 */
export function makeKeptItems<Item extends { readonly id: string }>(
  /** Which library, and which kind of item in it. */
  name: `${"music" | "books" | "shows"}/${string}`,
  schema: Schema.Codec<ReadonlyArray<Item>, string>,
  /** Few enough in a record that reading or writing one doesn't hold up the screen. */
  recordSize = 500,
) {
  const keyOf = (index: number): StorageKey => ({ area: "library", key: `${name}/${index}` });
  let records: Array<Map<string, Item>> = [];
  const recordOf = new Map<string, Map<string, Item>>();
  const unsaved = new Set<number>();

  function add(item: Item) {
    let record = records.at(-1);
    if (!record || record.size >= recordSize) {
      record = new Map();
      records.push(record);
    }
    record.set(item.id, item);
    recordOf.set(item.id, record);
    unsaved.add(records.length - 1);
  }

  return {
    all: () => records.flatMap((record) => Array.from(record.values())),
    get: (id: string) => recordOf.get(id)?.get(id),
    size: () => recordOf.size,
    recordCount: () => records.length,

    /** Adds an item, or replaces the one with its ID. Says whether that changed anything. */
    put(item: Item) {
      const record = recordOf.get(item.id);
      if (!record) {
        add(item);
        return true;
      }
      if (JSON.stringify(record.get(item.id)) === JSON.stringify(item)) return false;
      record.set(item.id, item);
      unsaved.add(records.indexOf(record));
      return true;
    },

    /** Removes the others, and gives their IDs. */
    keepOnly(isPresent: (id: string, item: Item) => boolean): ReadonlyArray<string> {
      const removed: Array<string> = [];
      for (const [index, record] of records.entries()) {
        for (const [id, item] of record) {
          if (isPresent(id, item)) continue;
          removed.push(id);
          record.delete(id);
          recordOf.delete(id);
          unsaved.add(index);
        }
      }
      return removed;
    },

    clear() {
      records = [];
      recordOf.clear();
      unsaved.clear();
    },

    /** What to write to bring storage up to date. Call `putBack` if it then can't be written. */
    takeUnsaved() {
      const taken = Array.from(unsaved);
      unsaved.clear();
      return {
        changes: taken.map((index): StorageChange => ({
          ...keyOf(index),
          value: JSON.stringify(Array.from(records[index]?.values() ?? [])),
        })),
        putBack: () => taken.forEach((index) => unsaved.add(index)),
      };
    },

    /** Reads as many records as were saved. Says whether they were all in order. */
    load: Effect.fnUntraced(function* (storage: StorageService, count: number) {
      let inOrder = true;
      for (let index = 0; index < count; index += 1) {
        const items = yield* storage.read(keyOf(index)).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(schema)),
          Effect.orElseSucceed((): ReadonlyArray<Item> | undefined => undefined),
        );
        if (!items) {
          inOrder = false;
          // Its items will be read again and kept elsewhere, so what is stored there must go.
          unsaved.add(index);
        }
        const record = new Map(items?.map((item) => [item.id, item]));
        records.push(record);
        for (const id of record.keys()) recordOf.set(id, record);
      }
      return inOrder;
    }),
    /** Removes records that another account left. */
    remove: (count: number): ReadonlyArray<StorageChange> =>
      Array.from({ length: count }, (_, index) => ({ ...keyOf(index), value: undefined })),
  };
}

type InLibrary = { readonly id: string; readonly libraryId?: string };

/**
 * Which of a server's libraries it still lists, but suddenly with nothing in them. That is more likely a disk
 * that isn't there, so what they had stays.
 */
export function findEmptied(
  held: ReadonlyArray<InLibrary>,
  libraryIds: ReadonlySet<string>,
  isPresent: (id: string) => boolean,
) {
  const emptied = new Set<string>();
  const filled = new Set<string>();
  for (const { id, libraryId } of held) {
    if (libraryId === undefined || !libraryIds.has(libraryId)) continue;
    if (isPresent(id)) filled.add(libraryId);
    else emptied.add(libraryId);
  }
  for (const id of filled) emptied.delete(id);
  return {
    emptied,
    /** Something that doesn't say where it is from, such as an artist, could be from any of them. */
    stays: ({ libraryId }: Pick<InLibrary, "libraryId">) =>
      libraryId === undefined ? emptied.size > 0 : emptied.has(libraryId),
  };
}

/** Whether the server lists a library that nothing is known to be in. */
export function hasEmptyLibrary(
  libraries: ReadonlyArray<Pick<InLibrary, "id">>,
  held: ReadonlyArray<Pick<InLibrary, "libraryId">>,
) {
  const filled = new Set(held.map(({ libraryId }) => libraryId));
  return libraries.some(({ id }) => !filled.has(id));
}

/** What a library copy needs of each kind, whatever its items are. */
export type StoredKind = Pick<
  ReturnType<typeof makeKeptItems>,
  "recordCount" | "clear" | "takeUnsaved" | "load" | "remove"
>;
