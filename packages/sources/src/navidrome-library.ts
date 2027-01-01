import {
  MOST_ADDED,
  SourceFailure,
  type Album,
  type LibraryName,
  type MusicLibraryPart,
  type MusicScan,
  type SourceEffect,
  type Track,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import { reader } from "./read-items.ts";

/**
 * The parts of a reply that hold the library. Its items are checked one by one, later. But without one of
 * the libraries, everything in it would seem to be gone, so one that can't be read fails them all.
 */
export const libraryReply = {
  musicFolders: Schema.optional(
    Schema.Struct({
      musicFolder: Schema.optional(
        Schema.Array(
          Schema.Struct({
            // Navidrome gives a number, where the API has a text.
            id: Schema.Union([Schema.NonEmptyString, Schema.Int]),
            name: Schema.optional(Schema.String),
          }),
        ),
      ),
    }),
  ),
  scanStatus: Schema.optional(
    Schema.Struct({
      scanning: Schema.Boolean,
      count: Schema.Int,
      lastScan: Schema.optional(Schema.String),
    }),
  ),
  // A kind that found nothing is left out.
  searchResult3: Schema.optional(
    Schema.Struct({
      artist: Schema.optional(Schema.Array(Schema.Unknown)),
      album: Schema.optional(Schema.Array(Schema.Unknown)),
      song: Schema.optional(Schema.Array(Schema.Unknown)),
    }),
  ),
  albumList2: Schema.optional(
    Schema.Struct({ album: Schema.optional(Schema.Array(Schema.Unknown)) }),
  ),
  album: Schema.optional(Schema.Struct({ song: Schema.optional(Schema.Array(Schema.Unknown)) })),
};
const Reply = Schema.Struct(libraryReply);

const text = Schema.optional(Schema.String);
const number = Schema.optional(Schema.Finite);
// Navidrome leaves out what is empty or 0, or sends an empty text.
const named = { id: Schema.NonEmptyString, sortName: text, coverArt: text, created: text };
const credited = {
  artist: text,
  displayArtist: text,
  artists: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.NonEmptyString }))),
};

const RawArtist = Schema.Struct({ ...named, name: Schema.String });
const RawAlbum = Schema.Struct({
  ...named,
  ...credited,
  name: Schema.String,
  year: number,
  played: text,
  genres: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.NonEmptyString }))),
});
const RawSong = Schema.Struct({
  ...named,
  ...credited,
  title: Schema.String,
  albumId: Schema.NonEmptyString,
  duration: number,
  played: text,
  track: number,
  discNumber: number,
  replayGain: Schema.optional(
    Schema.Struct({ trackGain: number, trackPeak: number, albumGain: number, albumPeak: number }),
  ),
});

function nameOf(raw: typeof RawArtist.Type | typeof RawAlbum.Type | typeof RawSong.Type) {
  const addedAt = raw.created ? Date.parse(raw.created) : Number.NaN;
  return {
    id: raw.id,
    title: "title" in raw ? raw.title : raw.name,
    ...(raw.sortName ? { sortTitle: raw.sortName } : {}),
    ...(raw.coverArt ? { coverId: raw.coverArt } : {}),
    ...(Number.isNaN(addedAt) ? {} : { addedAt }),
  } satisfies LibraryName;
}

const creditsOf = (raw: typeof RawAlbum.Type | typeof RawSong.Type) => ({
  artist: raw.displayArtist || raw.artist || "",
  artistIds: raw.artists?.map(({ id }) => id) ?? [],
});

function playedAtOf({ played }: typeof RawAlbum.Type | typeof RawSong.Type) {
  const playedAt = played ? Date.parse(played) : Number.NaN;
  return Number.isFinite(playedAt) ? { playedAt } : {};
}

const toAlbum = (raw: typeof RawAlbum.Type): Album => ({
  ...nameOf(raw),
  ...creditsOf(raw),
  ...playedAtOf(raw),
  ...(raw.year ? { year: raw.year } : {}),
  ...(raw.genres?.length ? { genres: raw.genres.map(({ name }) => name) } : {}),
});

function toTrack(raw: typeof RawSong.Type): Track {
  const { trackGain, trackPeak, albumGain, albumPeak } = raw.replayGain ?? {};
  return {
    ...nameOf(raw),
    ...creditsOf(raw),
    ...playedAtOf(raw),
    albumId: raw.albumId,
    durationSeconds: raw.duration ?? 0,
    ...(raw.track ? { trackNumber: raw.track } : {}),
    ...(raw.discNumber ? { discNumber: raw.discNumber } : {}),
    ...(trackGain === undefined ? {} : { trackGainDb: trackGain }),
    ...(trackPeak === undefined ? {} : { trackPeak }),
    ...(albumGain === undefined ? {} : { albumGainDb: albumGain }),
    ...(albumPeak === undefined ? {} : { albumPeak }),
  };
}

const readArtists = reader("artist", RawArtist, nameOf);
const readAlbums = reader("album", RawAlbum, toAlbum);
export const readTracks = reader("track", RawSong, toTrack);

export type LibraryEndpoint =
  | "getMusicFolders"
  | "search3"
  | "getScanStatus"
  | "getAlbumList2"
  | "getAlbum";
type Send = (
  endpoint: LibraryEndpoint,
  params?: Readonly<Record<string, string>>,
) => SourceEffect<typeof Reply.Type>;

const invalidReply = Effect.fail(new SourceFailure({ reason: "invalid-reply" }));

export const readScan = (send: Send): SourceEffect<MusicScan> =>
  Effect.flatMap(send("getScanStatus"), ({ scanStatus }) => {
    if (!scanStatus) return invalidReply;
    const finishedAt =
      scanStatus.scanning || !scanStatus.lastScan ? Number.NaN : Date.parse(scanStatus.lastScan);
    return Effect.succeed({
      trackCount: scanStatus.count,
      ...(Number.isNaN(finishedAt) ? {} : { finishedAt }),
    });
  });

const PAGE = 500;
const kinds = ["artist", "album", "song"] as const;
type Kind = (typeof kinds)[number];
/** Where to read on. A kind that has been read to its end is missing. */
type Next = Partial<Record<Kind, number>>;

/**
 * Reads everything with an empty search, which Navidrome recommends for a full copy. An item doesn't say
 * which of the server's libraries it is in, so when there are several, each is read by itself.
 */
export function readLibrary(send: Send): Stream.Stream<MusicLibraryPart, SourceFailure> {
  return Stream.unwrap(
    Effect.map(send("getMusicFolders"), ({ musicFolders }) => {
      const folders = musicFolders?.musicFolder ?? [];
      const libraries = folders.map(({ id, name }) => ({
        id: String(id),
        title: name || String(id),
      }));
      const [first, ...others] = libraries;
      if (!first) return readFolder(send);
      const inLibrary = ({ id }: LibraryName) =>
        readFolder(send, others.length > 0 ? id : undefined).pipe(
          Stream.map((part) => ({
            ...part,
            libraries,
            albums: part.albums.map((album) => ({ ...album, libraryId: id })),
            tracks: part.tracks.map((track) => ({ ...track, libraryId: id })),
          })),
        );
      return Stream.flatMap(Stream.fromIterable(libraries), inLibrary);
    }),
  );
}

/** Reads one library, or everything. */
function readFolder(send: Send, folderId?: string): Stream.Stream<MusicLibraryPart, SourceFailure> {
  const inFolder = folderId === undefined ? {} : { musicFolderId: folderId };
  const search = (from: Next, count: number) =>
    send("search3", {
      ...inFolder,
      query: "",
      ...Object.fromEntries(
        kinds.flatMap((kind) => [
          [`${kind}Offset`, String(from[kind] ?? 0)],
          [`${kind}Count`, from[kind] === undefined ? "0" : String(count)],
        ]),
      ),
    }).pipe(
      Effect.flatMap(({ searchResult3 }) =>
        searchResult3 ? Effect.succeed(searchResult3) : invalidReply,
      ),
    );

  /**
   * A search that failed inside Navidrome also answers "ok" with nothing in it. A library always has
   * artists and albums if it has Tracks, so nothing at all is only right when the server has none.
   */
  const checkNothing = Effect.gen(function* () {
    if (folderId === undefined) {
      const { trackCount } = yield* readScan(send);
      if (trackCount > 0) return yield* invalidReply;
      return;
    }
    // The scan counts all libraries together. This list doesn't hide its errors.
    const { albumList2 } = yield* send("getAlbumList2", { ...inFolder, type: "newest", size: "1" });
    if (!albumList2 || albumList2.album?.length) return yield* invalidReply;
  });

  /**
   * Whether these really are where each kind ends. Asking for the last item again, and the one after it,
   * tells that from a hidden error and from a page that lacked some.
   */
  const checkEnds = Effect.fnUntraced(function* (ends: Next) {
    const kindsWithItems = kinds.filter((kind) => ends[kind]);
    if (kindsWithItems.length < Object.keys(ends).length) yield* checkNothing;
    if (kindsWithItems.length === 0) return;
    const from: Next = {};
    for (const kind of kindsWithItems) from[kind] = (ends[kind] ?? 0) - 1;
    const last = yield* search(from, 2);
    if (kindsWithItems.some((kind) => last[kind]?.length !== 1)) return yield* invalidReply;
  });

  const start: Next = { artist: 0, album: 0, song: 0 };
  return Stream.paginate(start, (from) =>
    Effect.gen(function* () {
      const found = yield* search(from, PAGE);
      const next: Next = {};
      const ends: Next = {};
      for (const kind of kinds) {
        const offset = from[kind];
        if (offset === undefined) continue;
        const { length } = found[kind] ?? [];
        if (length === PAGE) next[kind] = offset + PAGE;
        else ends[kind] = offset + length;
      }
      if (Object.keys(ends).length > 0) yield* checkEnds(ends);
      const [artists, albums, tracks] = [
        yield* readArtists(found.artist ?? []),
        yield* readAlbums(found.album ?? []),
        yield* readTracks(found.song ?? []),
      ];
      const part: MusicLibraryPart = {
        artists: artists.items,
        albums: albums.items,
        tracks: tracks.items,
        unreadable: [...artists.unreadable, ...albums.unreadable, ...tracks.unreadable],
      };
      return [[part], Object.keys(next).length > 0 ? Option.some(next) : Option.none()] as const;
    }),
  );
}

/** The newest albums from one request, and then the Tracks of each from another. */
export function readMusicForHome(send: Send): Stream.Stream<MusicLibraryPart, SourceFailure> {
  const nothing: MusicLibraryPart = { artists: [], albums: [], tracks: [], unreadable: [] };
  const newest = Effect.gen(function* () {
    const { albumList2 } = yield* send("getAlbumList2", {
      type: "newest",
      size: String(MOST_ADDED),
    });
    if (!albumList2) return yield* invalidReply;
    const { items: albums, unreadable } = yield* readAlbums(albumList2.album ?? []);
    return { ...nothing, albums, unreadable };
  });
  const tracksOf = Effect.fnUntraced(function* ({ id }: Album) {
    const { album } = yield* send("getAlbum", { id });
    const { items: tracks, unreadable } = yield* readTracks(album?.song ?? []);
    return { ...nothing, tracks, unreadable };
  });
  // The whole library has them too, so one album doesn't hold up the others.
  const tracksOrNothing = (album: Album) => Effect.orElseSucceed(tracksOf(album), () => nothing);
  return Stream.unwrap(
    Effect.map(newest, (part) =>
      Stream.concat(
        Stream.succeed(part),
        Stream.fromIterable(part.albums).pipe(
          Stream.mapEffect(tracksOrNothing, { concurrency: 4, unordered: true }),
        ),
      ),
    ),
  );
}
