import { later } from "./sorting.ts";
import type { LibraryName } from "./sources.ts";

// What the views of music and of Books share.

/** Something that has other items in it. Its dates are the latest of what it has. */
export type Group = LibraryName & {
  /** Its own cover, or else that of its first item. */
  readonly pictureId?: string;
  readonly playedAt?: number;
};

export function makeGroup(
  name: LibraryName,
  items: ReadonlyArray<LibraryName>,
  playedAt: number | undefined,
): Group {
  const pictureId = name.coverId ?? items.find(({ coverId }) => coverId !== undefined)?.coverId;
  const addedAt = items.reduce<number | undefined>(
    (latest, item) => later(latest, item.addedAt),
    undefined,
  );
  return {
    ...name,
    ...(pictureId === undefined ? {} : { pictureId }),
    ...(addedAt === undefined ? {} : { addedAt }),
    ...(playedAt === undefined ? {} : { playedAt }),
  };
}

export function addTo<Id, Item>(groups: Map<Id, Array<Item>>, id: Id, item: Item) {
  const group = groups.get(id);
  if (group) group.push(item);
  else groups.set(id, [item]);
}

/** Works a value out when it is first asked for, and gives that one until it is forgotten. */
export function makeMemo<Key, Value>() {
  const known = new Map<Key, { readonly value: Value }>();
  return {
    get(key: Key, work: () => Value): Value {
      const entry = known.get(key) ?? { value: work() };
      known.set(key, entry);
      return entry.value;
    },
    forget(isOld: (key: Key) => boolean = () => true) {
      for (const key of Array.from(known.keys())) if (isOld(key)) known.delete(key);
    },
  };
}
