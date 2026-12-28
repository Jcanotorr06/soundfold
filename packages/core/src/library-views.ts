import type { makeKeptItems } from "./kept-items.ts";
import {
  type AlbumOrder,
  type LibraryOrder,
  lastPlayed,
  type PlayTimes,
  sortAlbums,
  sortAgainByName,
  sortByName,
  sortItems,
  sortOnRecord,
  sortTracks,
  type TrackOrder,
} from "./sorting.ts";
import type { Album, Favourite, LibraryName, Track } from "./sources.ts";

export type AlbumWithTracks = {
  readonly album: Album;
  /** By disc and number. Those without a disc are on the first one. */
  readonly tracks: ReadonlyArray<Track>;
  readonly discs: ReadonlyArray<{
    readonly number: number;
    readonly tracks: ReadonlyArray<Track>;
  }>;
  readonly durationSeconds: number;
};

/** An artist or a genre, with their albums. Its dates are the latest of what it has. */
export type AlbumGroup = LibraryName & {
  /** Its own cover, or else that of its first album. */
  readonly pictureId?: string;
  readonly playedAt?: number;
  readonly albums: ReadonlyArray<Album>;
};

export interface FavouriteLists {
  readonly tracks: ReadonlyArray<Track>;
  readonly albums: ReadonlyArray<Album>;
  readonly artists: ReadonlyArray<AlbumGroup>;
}

type Kept<Item extends { readonly id: string }> = Pick<
  ReturnType<typeof makeKeptItems<Item>>,
  "all" | "get"
>;

interface Played {
  readonly albums: PlayTimes;
  readonly tracks: PlayTimes;
}

/** What this device knows beyond its copy of the library. */
interface OnDevice {
  readonly played: () => Played;
  readonly favourites: () =>
    | Readonly<Record<`${Favourite["kind"]}Ids`, ReadonlySet<string>>>
    | undefined;
}

/** Works a value out when it is first asked for, and gives that one until it is forgotten. */
function makeMemo<Value>() {
  const known = new Map<string, { readonly value: Value }>();
  return {
    get(key: string, work: () => Value): Value {
      const entry = known.get(key) ?? { value: work() };
      known.set(key, entry);
      return entry.value;
    },
    forget(isOld: (key: string) => boolean = () => true) {
      for (const key of Array.from(known.keys())) if (isOld(key)) known.delete(key);
    },
  };
}

function withTracks(album: Album, unsorted: ReadonlyArray<Track>): AlbumWithTracks {
  const tracks = sortOnRecord(unsorted);
  const discs = new Map<number, Array<Track>>();
  for (const track of tracks) {
    const number = track.discNumber ?? 1;
    const disc = discs.get(number);
    if (disc) disc.push(track);
    else discs.set(number, [track]);
  }
  return {
    album,
    tracks,
    discs: Array.from(discs, ([number, onDisc]) => ({ number, tracks: onDisc })),
    durationSeconds: tracks.reduce((total, { durationSeconds }) => total + durationSeconds, 0),
  };
}

function itemsWithIds<Item>(
  ids: ReadonlySet<string> | undefined,
  get: (id: string) => Item | undefined,
) {
  return Array.from(ids ?? []).flatMap((id) => get(id) ?? []);
}

/** The later of two times, of which either can be missing. */
const later = (one: number | undefined, other: number | undefined) =>
  one === undefined || other === undefined ? (one ?? other) : Math.max(one, other);

function noteTime(times: Map<string, number>, id: string, time: number | undefined) {
  const latest = later(times.get(id), time);
  if (latest !== undefined) times.set(id, latest);
}

function makeGroup(
  name: LibraryName,
  albums: ReadonlyArray<Album>,
  playedAt: number | undefined,
): AlbumGroup {
  const pictureId = name.coverId ?? albums.find(({ coverId }) => coverId !== undefined)?.coverId;
  const addedAt = albums.reduce<number | undefined>(
    (latest, album) => later(latest, album.addedAt),
    undefined,
  );
  return {
    ...name,
    albums,
    ...(pictureId === undefined ? {} : { pictureId }),
    ...(addedAt === undefined ? {} : { addedAt }),
    ...(playedAt === undefined ? {} : { playedAt }),
  };
}

const RECENTLY_PLAYED: LibraryOrder = "recently-played";
const goesByPlays = (order: string) => order.startsWith(RECENTLY_PLAYED);

/**
 * What the screens show of the library copy. Each list is worked out when a screen asks for it, and is
 * the same one until something in it changes, so that screens can compare them.
 */
export function makeLibraryViews(
  albums: Kept<Album>,
  tracks: Kept<Track>,
  artists: Kept<LibraryName>,
  onDevice: OnDevice,
) {
  const albumLists = makeMemo<ReadonlyArray<Album>>();
  const trackLists = makeMemo<ReadonlyArray<Track>>();
  const artistLists = makeMemo<ReadonlyArray<AlbumGroup>>();
  const genreLists = makeMemo<ReadonlyArray<AlbumGroup>>();
  const favouriteLists = makeMemo<FavouriteLists>();
  const credited = makeMemo<ReadonlyArray<LibraryName>>();
  const pages = makeMemo<AlbumWithTracks | undefined>();
  let tracksByName: ReadonlyArray<Track> = [];
  let playedHere: Played | undefined;
  let tracksByAlbum: Map<string, Array<Track>> | undefined;
  let artistGroups: ReadonlyMap<string, AlbumGroup> | undefined;
  let genreGroups: ReadonlyMap<string, AlbumGroup> | undefined;

  const playTimes = () => (playedHere ??= onDevice.played());

  const albumsIn = (order: AlbumOrder): ReadonlyArray<Album> =>
    albumLists.get(order, () =>
      order === "name"
        ? sortByName(albums.all())
        : sortAlbums(albumsIn("name"), order, playTimes().albums),
    );

  const tracksIn = (order: TrackOrder, reversed = false): ReadonlyArray<Track> =>
    trackLists.get(reversed ? `${order} reversed` : order, () =>
      order === "name" && !reversed
        ? (tracksByName = sortAgainByName(tracksByName, tracks.all()))
        : sortTracks(tracksIn("name"), order, {
            reversed,
            played: playTimes().tracks,
            albumsByName: () => albumsIn("name"),
            artist: artists.get,
          }),
    );

  function groupTracks() {
    const groups = new Map<string, Array<Track>>();
    for (const track of tracks.all()) {
      const group = groups.get(track.albumId);
      if (group) group.push(track);
      else groups.set(track.albumId, [track]);
    }
    return groups;
  }

  /** An artist has the albums that are by them, and those with a Track by them. */
  function groupByArtist() {
    const albumsOf = new Map<string, Set<Album>>();
    const played = new Map<string, number>();
    function note(ids: ReadonlyArray<string>, album: Album, playedAt: number | undefined) {
      for (const id of ids) {
        const group = albumsOf.get(id);
        if (group) group.add(album);
        else albumsOf.set(id, new Set([album]));
        noteTime(played, id, playedAt);
      }
    }
    for (const album of albums.all()) note(album.artistIds, album, album.playedAt);
    for (const { artistIds, albumId, playedAt } of tracks.all()) {
      const album = albums.get(albumId);
      if (album) note(artistIds, album, playedAt);
    }
    return new Map(
      artists.all().map((artist) => {
        const byYear = sortAlbums(sortByName(albumsOf.get(artist.id) ?? []), "year");
        return [artist.id, makeGroup(artist, byYear, played.get(artist.id))];
      }),
    );
  }

  function groupByGenre() {
    const albumsOf = new Map<string, Array<Album>>();
    const played = new Map<string, number>();
    for (const album of albumsIn("name")) {
      for (const genre of album.genres ?? []) {
        const group = albumsOf.get(genre);
        if (group) group.push(album);
        else albumsOf.set(genre, [album]);
        noteTime(played, genre, album.playedAt);
      }
    }
    return new Map(
      Array.from(albumsOf, ([genre, inGenre]) => [
        genre,
        makeGroup({ id: genre, title: genre }, inGenre, played.get(genre)),
      ]),
    );
  }

  const artist = (id: string) => (artistGroups ??= groupByArtist()).get(id);
  const genre = (id: string) => (genreGroups ??= groupByGenre()).get(id);

  /** When this device last played something by each artist, and in each genre. */
  function playedGroups() {
    const { tracks: playedTracks, albums: playedAlbums } = playTimes();
    const times = { artists: new Map<string, number>(), genres: new Map<string, number>() };
    for (const [id, time] of playedTracks) {
      for (const artistId of tracks.get(id)?.artistIds ?? [])
        noteTime(times.artists, artistId, time);
    }
    for (const [id, time] of playedAlbums) {
      const album = albums.get(id);
      for (const artistId of album?.artistIds ?? []) noteTime(times.artists, artistId, time);
      for (const name of album?.genres ?? []) noteTime(times.genres, name, time);
    }
    return times;
  }

  return {
    albums: albumsIn,
    /** Every column's usual way is A to Z, the shortest or the newest first. */
    tracks: tracksIn,
    /** When a Track was last played, as far as the server or this device knows. */
    lastPlayedAt: (track: Track) => lastPlayed(track, playTimes().tracks),
    /** Those with an album, because a server also lists people who only wrote or produced something. */
    artists: (order: LibraryOrder) =>
      artistLists.get(order, () => {
        const withAlbums = Array.from((artistGroups ??= groupByArtist()).values()).filter(
          (group) => group.albums.length > 0,
        );
        return sortItems(sortByName(withAlbums), order, playedGroups().artists);
      }),
    genres: (order: LibraryOrder) =>
      genreLists.get(order, () =>
        sortItems(
          sortByName((genreGroups ??= groupByGenre()).values()),
          order,
          playedGroups().genres,
        ),
      ),
    favouriteLists: (order: LibraryOrder) =>
      favouriteLists.get(order, () => {
        const ids = onDevice.favourites();
        const shown = {
          tracks: sortByName(itemsWithIds(ids?.trackIds, tracks.get)),
          albums: sortByName(itemsWithIds(ids?.albumIds, albums.get)),
          artists: sortByName(itemsWithIds(ids?.artistIds, artist)),
        };
        return {
          tracks: sortItems(shown.tracks, order, playTimes().tracks),
          albums: sortItems(shown.albums, order, playTimes().albums),
          artists: sortItems(shown.artists, order, playedGroups().artists),
        };
      }),
    /** An album with the Tracks that have arrived so far. */
    album: (id: string) =>
      pages.get(id, () => {
        const album = albums.get(id);
        tracksByAlbum ??= groupTracks();
        return album && withTracks(album, tracksByAlbum.get(id) ?? []);
      }),
    /** An artist with their albums, the newest first. */
    artist,
    /** A genre with its albums, by name. */
    genre,
    /** The artists that a Track or an album credits, as far as they have arrived. */
    artistsOf: (ids: ReadonlyArray<string>) =>
      credited.get(ids.join("\n"), () => ids.flatMap((id) => artists.get(id) ?? [])),

    /** Call these when something changes, so that the lists are worked out again. */
    forget: {
      items(changed: {
        readonly albums: boolean;
        readonly tracks: boolean;
        readonly artists: boolean;
      }) {
        if (!changed.albums && !changed.tracks && !changed.artists) return;
        playedHere = undefined;
        if (changed.albums) albumLists.forget();
        if (changed.tracks) {
          trackLists.forget();
          tracksByAlbum = undefined;
        } else {
          // These two go by names that aren't in the Track itself.
          trackLists.forget((key) => key.startsWith("album") || key.startsWith("artist"));
        }
        if (changed.albums || changed.tracks) pages.forget();
        artistGroups = undefined;
        artistLists.forget();
        if (changed.albums) {
          genreGroups = undefined;
          genreLists.forget();
        }
        if (changed.artists) credited.forget();
        favouriteLists.forget();
      },
      plays() {
        playedHere = undefined;
        for (const lists of [albumLists, trackLists, artistLists, genreLists, favouriteLists])
          lists.forget(goesByPlays);
      },
      favourites: () => favouriteLists.forget(),
    },
  };
}
