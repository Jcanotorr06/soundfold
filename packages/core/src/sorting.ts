import type { Album, Episode, LibraryName, Track } from "./sources.ts";

// Each list has the orders as a listener chooses between them.

/** How every view of the library can be sorted. */
export const libraryOrders = ["name", "recently-added", "recently-played"] as const;
export type LibraryOrder = (typeof libraryOrders)[number];
export const albumOrders = ["name", "year", "recently-added", "recently-played"] as const;
export type AlbumOrder = (typeof albumOrders)[number];
export const episodeOrders = ["published", "name", "recently-added"] as const;
export type EpisodeOrder = (typeof episodeOrders)[number];
/** The table of Tracks sorts by each of its columns. */
export const trackOrders = [
  "name",
  "artist",
  "album",
  "length",
  "recently-added",
  "recently-played",
] as const;
export type TrackOrder = (typeof trackOrders)[number];
/** So does that of a playlist, which starts in the playlist's own order. */
export const playlistOrders = ["playlist", ...trackOrders] as const;
export type PlaylistOrder = (typeof playlistOrders)[number];

// Intl's collators differ between Android and browsers, so names are turned into keys that compare the
// same everywhere.

/** Letters that Unicode doesn't take apart into an ordinary letter and an accent. */
const PLAIN: Readonly<Record<string, string>> = {
  æ: "ae",
  đ: "d",
  ð: "d",
  ħ: "h",
  ı: "i",
  ł: "l",
  ø: "o",
  œ: "oe",
  ß: "ss",
  þ: "th",
};
const SPECIAL = new RegExp(`[${Object.keys(PLAIN).join("")}]`, "gu");
const ASCII = /^[\0-\x7f]*$/u;

/** Without capitals and accents. */
export function plain(name: string) {
  const lower = name.toLowerCase();
  if (ASCII.test(lower)) return lower;
  return lower
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(SPECIAL, (letter) => PLAIN[letter] ?? letter);
}

/** Puts a number's length before it, so that 2 comes before 10. */
const byValue = (digits: string) => {
  const number = digits.replace(/^0+(?=\d)/u, "");
  return String(number.length).padStart(3, "0") + number;
};

const nameKey = (name: string) => plain(name).replace(/\d+/gu, byValue);
const withoutArticle = (name: string) => name.trim().replace(/^(?:the|an?)\s+(?=\S)/iu, "");

/** Kept, because working them out takes longer than sorting by them. */
const sortKeys = new WeakMap<LibraryName, string>();
function sortKey(item: LibraryName) {
  const known = sortKeys.get(item);
  if (known !== undefined) return known;
  const key = nameKey(item.sortTitle ?? withoutArticle(item.title));
  sortKeys.set(item, key);
  return key;
}

const compare = <Value extends number | string>(one: Value, other: Value) =>
  one < other ? -1 : one > other ? 1 : 0;

interface Keyed<Item> {
  readonly item: Item;
  readonly key: string;
}
const withKey = <Item extends LibraryName>(item: Item): Keyed<Item> => ({
  item,
  key: sortKey(item),
});
const compareNames = (one: Keyed<LibraryName>, other: Keyed<LibraryName>) =>
  compare(one.key, other.key) ||
  compare(one.item.title, other.item.title) ||
  compare(one.item.id, other.item.id);

/** Which of two items comes first in order of name. */
export const compareItemNames = (one: LibraryName, other: LibraryName) =>
  compareNames(withKey(one), withKey(other));

export const sortByName = <Item extends LibraryName>(items: Iterable<Item>): ReadonlyArray<Item> =>
  Array.from(items, withKey)
    .sort(compareNames)
    .map(({ item }) => item);

/**
 * Sorts what was in order before, now that some of it has changed. A large library arrives in a
 * hundred parts, and sorting all of it for each one would keep a phone busy.
 */
export function sortAgainByName<Item extends LibraryName>(
  before: ReadonlyArray<Item>,
  items: Iterable<Item>,
): ReadonlyArray<Item> {
  const added = new Set(items);
  // Takes out those that were there already.
  const kept = before.filter((item) => added.delete(item));
  const sorted: Array<Item> = [];
  let next = 0;
  for (const item of sortByName(added)) {
    const adding = withKey(item);
    for (let one = kept[next]; one && compareNames(withKey(one), adding) < 0; one = kept[next]) {
      sorted.push(one);
      next += 1;
    }
    sorted.push(item);
  }
  return sorted.concat(kept.slice(next));
}

interface SortedBy<Item> {
  readonly value: (item: Item) => number | string | undefined;
  readonly highestFirst: boolean;
  /** Decides between equals, which otherwise stay in the order that they were in. */
  readonly between?: (one: Item, other: Item) => number;
}

/** What has no value comes last, whichever way it goes. */
function sortBy<Item>(
  items: ReadonlyArray<Item>,
  { value, highestFirst, between }: SortedBy<Item>,
): ReadonlyArray<Item> {
  const direction = highestFirst ? -1 : 1;
  return items
    .map((item) => ({ item, value: value(item) }))
    .sort((one, other) => {
      if (one.value === undefined || other.value === undefined)
        return Number(one.value === undefined) - Number(other.value === undefined);
      return direction * compare(one.value, other.value) || (between?.(one.item, other.item) ?? 0);
    })
    .map(({ item }) => item);
}

/** When this device last played something, by ID. The server may not know yet. */
export type PlayTimes = ReadonlyMap<string, number>;

type Dated = LibraryName & { readonly playedAt?: number };

/** The later of two times, of which either can be missing. */
export const later = (one: number | undefined, other: number | undefined) =>
  one === undefined || other === undefined ? (one ?? other) : Math.max(one, other);

/** Notes when something with this ID was played, unless a later time is there already. */
export function noteTime(times: Map<string, number>, id: string, time: number | undefined) {
  const latest = later(times.get(id), time);
  if (latest !== undefined) times.set(id, latest);
}

/** The later of the server's time and the device's own. */
export const lastPlayed = ({ id, playedAt }: Dated, onDevice: PlayTimes | undefined) =>
  later(onDevice?.get(id), playedAt);

// These take items that are in order of name already, so that equals stay in that order.

export function sortItems<Item extends Dated>(
  byName: ReadonlyArray<Item>,
  order: LibraryOrder,
  played?: PlayTimes,
  reversed = false,
): ReadonlyArray<Item> {
  switch (order) {
    case "name":
      return reversed ? byName.toReversed() : byName;
    case "recently-added":
      return sortBy(byName, { value: ({ addedAt }) => addedAt, highestFirst: !reversed });
    case "recently-played":
      return sortBy(byName, {
        value: (item) => lastPlayed(item, played),
        highestFirst: !reversed,
      });
  }
}

export const sortAlbums = (
  byName: ReadonlyArray<Album>,
  order: AlbumOrder,
  played?: PlayTimes,
): ReadonlyArray<Album> =>
  order === "year"
    ? sortBy(byName, { value: ({ year }) => year, highestFirst: true })
    : sortItems(byName, order, played);

/** By the date they were published, the newest first. That isn't when the server got them. */
export const sortEpisodes = (
  byName: ReadonlyArray<Episode>,
  order: EpisodeOrder,
): ReadonlyArray<Episode> =>
  order === "published"
    ? sortBy(byName, { value: ({ publishedAt }) => publishedAt, highestFirst: true })
    : sortItems(byName, order);

/** Where a Book comes in its series, by a number such as "2" or "1.5". */
export function sequenceNumber(sequence: string | undefined) {
  const number = Number.parseFloat(sequence ?? "");
  return Number.isNaN(number) ? undefined : number;
}

/** By number. Those without one come last. */
export const sortBySequence = <Item>(
  byName: ReadonlyArray<Item>,
  sequenceOf: (item: Item) => string | undefined,
): ReadonlyArray<Item> =>
  sortBy(byName, {
    value: (item) => sequenceNumber(sequenceOf(item)),
    highestFirst: false,
  });

/** By disc, then by number. */
export const compareOnRecord = (one: Track, other: Track) =>
  compare(one.discNumber ?? 1, other.discNumber ?? 1) ||
  compare(one.trackNumber ?? 0, other.trackNumber ?? 0);

/** The order on the record. */
export const sortOnRecord = (tracks: Iterable<Track>) =>
  [...sortByName(tracks)].sort(compareOnRecord);

export function sortTracks(
  byName: ReadonlyArray<Track>,
  order: TrackOrder,
  {
    reversed,
    played,
    albumsByName,
    artist: artistWithId,
  }: {
    readonly reversed: boolean;
    readonly played: PlayTimes;
    readonly albumsByName: () => ReadonlyArray<Album>;
    readonly artist: (id: string) => LibraryName | undefined;
  },
): ReadonlyArray<Track> {
  switch (order) {
    case "artist": {
      const keys = new Map<string, string>();
      return sortBy(byName, {
        value: ({ artist, artistIds: [first] }) => {
          if (artist === "") return undefined;
          // One artist sorts as in the list of artists. Several together have no name to sort by.
          const only = first === undefined ? undefined : artistWithId(first);
          const key =
            only?.title === artist
              ? sortKey(only)
              : (keys.get(artist) ?? nameKey(withoutArticle(artist)));
          keys.set(artist, key);
          return key;
        },
        highestFirst: reversed,
      });
    }
    case "album": {
      const positions = new Map(albumsByName().map(({ id }, index) => [id, index]));
      return sortBy(byName, {
        value: ({ albumId }) => positions.get(albumId),
        highestFirst: reversed,
        between: compareOnRecord,
      });
    }
    case "length":
      return sortBy(byName, {
        value: ({ durationSeconds }) => durationSeconds,
        highestFirst: reversed,
      });
    case "name":
    case "recently-added":
    case "recently-played":
      return sortItems(byName, order, played, reversed);
  }
}
