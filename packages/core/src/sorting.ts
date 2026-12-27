import type { Album, LibraryName, Track } from "./sources.ts";

export type AlbumOrder = "name" | "year" | "recently-added" | "recently-played";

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
function plain(name: string) {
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

function sortKey({ title, sortTitle }: LibraryName) {
  const name = sortTitle ?? title.trim().replace(/^(?:the|an?)\s+(?=\S)/iu, "");
  return plain(name).replace(/\d+/gu, byValue);
}

const compare = <Value extends number | string>(one: Value, other: Value) =>
  one < other ? -1 : one > other ? 1 : 0;

interface Keyed<Item> {
  readonly item: Item;
  readonly key: string;
}

const byName = (one: Keyed<LibraryName>, other: Keyed<LibraryName>) =>
  compare(one.key, other.key) ||
  compare(one.item.title, other.item.title) ||
  compare(one.item.id, other.item.id);

function sortBy<Item extends LibraryName>(
  items: Iterable<Item>,
  order: (one: Keyed<Item>, other: Keyed<Item>) => number,
): ReadonlyArray<Item> {
  return Array.from(items, (item) => ({ item, key: sortKey(item) }))
    .sort((one, other) => order(one, other) || byName(one, other))
    .map(({ item }) => item);
}

/** Highest first, and what has none last. */
const descending = (one: number | undefined, other: number | undefined) =>
  compare(other ?? Number.NEGATIVE_INFINITY, one ?? Number.NEGATIVE_INFINITY);

export function sortAlbums(
  albums: Iterable<Album>,
  order: AlbumOrder,
  played?: ReadonlyMap<string, number>,
) {
  switch (order) {
    case "name":
      return sortBy(albums, () => 0);
    case "year":
      return sortBy(albums, (one, other) => descending(one.item.year, other.item.year));
    case "recently-added":
      return sortBy(albums, (one, other) => descending(one.item.addedAt, other.item.addedAt));
    case "recently-played":
      const time = (album: Album) =>
        Math.max(
          played?.get(album.id) ?? Number.NEGATIVE_INFINITY,
          album.playedAt ?? Number.NEGATIVE_INFINITY,
        );
      return sortBy(albums, (one, other) => descending(time(one.item), time(other.item)));
  }
}

/** By disc, then by number. */
export const compareOnRecord = (one: Track, other: Track) =>
  compare(one.discNumber ?? 1, other.discNumber ?? 1) ||
  compare(one.trackNumber ?? 0, other.trackNumber ?? 0);

/** The order on the record. */
export const sortTracks = (tracks: Iterable<Track>) =>
  sortBy(tracks, ({ item: one }, { item: other }) => compareOnRecord(one, other));

export const sortTracksByName = (tracks: Iterable<Track>) => sortBy(tracks, () => 0);
