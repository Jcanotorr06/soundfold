import {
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

/** The parts of a reply that hold the library. Its items are checked one by one, later. */
export const libraryReply = {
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

const idOf = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.NonEmptyString }));

/** Reads each item on its own, so that a malformed one can't break the rest. */
const reader =
  <Raw, Item>(
    kind: "artist" | "album" | "track",
    decode: (raw: unknown) => Option.Option<Raw>,
    convert: (raw: Raw) => Item,
  ) =>
  (raws: ReadonlyArray<unknown>, unreadable: Array<string | undefined>) =>
    Effect.gen(function* () {
      const items: Array<Item> = [];
      for (const raw of raws) {
        const decoded = decode(raw);
        if (Option.isSome(decoded)) {
          items.push(convert(decoded.value));
          continue;
        }
        const id = Option.getOrUndefined(idOf(raw))?.id;
        unreadable.push(id);
        yield* Effect.logWarning("skipped a malformed item").pipe(
          Effect.annotateLogs({ kind, id: id ?? "none" }),
        );
      }
      return items;
    });

const readArtists = reader("artist", Schema.decodeUnknownOption(RawArtist), nameOf);
const readAlbums = reader("album", Schema.decodeUnknownOption(RawAlbum), toAlbum);
const readTracks = reader("track", Schema.decodeUnknownOption(RawSong), toTrack);

type Send = (
  endpoint: "search3" | "getScanStatus",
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

/** Reads everything with an empty search, which Navidrome recommends for a full copy. */
export function readLibrary(send: Send): Stream.Stream<MusicLibraryPart, SourceFailure> {
  const search = (from: Next, count: number) =>
    send("search3", {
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
   * A search that failed inside Navidrome also answers "ok" with nothing in it. After the last item,
   * asking for that item again tells the two apart. A library always has artists and albums if it has
   * Tracks, so nothing at all is only right when the server counts none.
   */
  const checkEnd = Effect.fnUntraced(function* (kind: Kind, offset: number) {
    if (offset === 0) {
      const { trackCount } = yield* readScan(send);
      if (trackCount > 0) return yield* invalidReply;
      return;
    }
    const last = yield* search({ [kind]: offset - 1 }, 1);
    if (!last[kind]?.length) return yield* invalidReply;
  });

  const start: Next = { artist: 0, album: 0, song: 0 };
  return Stream.paginate(start, (from) =>
    Effect.gen(function* () {
      const found = yield* search(from, PAGE);
      const next: Next = {};
      for (const kind of kinds) {
        const offset = from[kind];
        if (offset === undefined) continue;
        const { length } = found[kind] ?? [];
        if (length === 0) yield* checkEnd(kind, offset);
        else if (length === PAGE) next[kind] = offset + PAGE;
      }
      const unreadable: Array<string | undefined> = [];
      const part: MusicLibraryPart = {
        artists: yield* readArtists(found.artist ?? [], unreadable),
        albums: yield* readAlbums(found.album ?? [], unreadable),
        tracks: yield* readTracks(found.song ?? [], unreadable),
        unreadable,
      };
      return [[part], Object.keys(next).length > 0 ? Option.some(next) : Option.none()] as const;
    }),
  );
}
