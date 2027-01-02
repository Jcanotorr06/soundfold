import { addTo, type Group, makeGroup, makeMemo } from "./groups.ts";
import type { makeKeptItems } from "./kept-items.ts";
import {
  type AlbumOrder,
  type LibraryOrder,
  lastPlayed,
  noteTime,
  type PlaylistOrder,
  type PlayTimes,
  sortAlbums,
  sortAgainByName,
  sortByName,
  sortItems,
  sortOnRecord,
  sortTracks,
  type TrackOrder,
} from "./sorting.ts";
import type { Album, Favourite, LibraryName, Playlist, Track } from "./sources.ts";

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

/** An artist or a genre, with their albums. */
export type AlbumGroup = Group & { readonly albums: ReadonlyArray<Album> };

/** A playlist with those of its Tracks that the library has, in its own order. */
export type PlaylistWithTracks = Playlist & {
  readonly tracks: ReadonlyArray<Track>;
  readonly durationSeconds: number;
};

export interface FavouriteLists {
  readonly tracks: ReadonlyArray<Track>;
  readonly albums: ReadonlyArray<Album>;
  readonly artists: ReadonlyArray<AlbumGroup>;
}

export type Kept<Item extends { readonly id: string }> = Pick<
  ReturnType<typeof makeKeptItems<Item>>,
  "all" | "get"
>;

interface Played {
  readonly albums: PlayTimes;
  readonly tracks: PlayTimes;
}

/** What this device knows beyond its copy of the library. */
export interface OnDevice {
  readonly played: () => Played;
  readonly favourites: () =>
    | Readonly<Record<`${Favourite["kind"]}Ids`, ReadonlySet<string>>>
    | undefined;
  /** With what is still to be sent. Nothing until they are known. */
  readonly playlists: () => ReadonlyArray<Playlist> | undefined;
}

const noTracks: ReadonlyArray<Track> = [];

const lengthOf = (tracks: ReadonlyArray<Track>) =>
  tracks.reduce((total, { durationSeconds }) => total + durationSeconds, 0);

function withTracks(album: Album, unsorted: ReadonlyArray<Track>): AlbumWithTracks {
  const tracks = sortOnRecord(unsorted);
  const discs = new Map<number, Array<Track>>();
  for (const track of tracks) addTo(discs, track.discNumber ?? 1, track);
  return {
    album,
    tracks,
    discs: Array.from(discs, ([number, onDisc]) => ({ number, tracks: onDisc })),
    durationSeconds: lengthOf(tracks),
  };
}

function itemsWithIds<Item>(
  ids: ReadonlySet<string> | undefined,
  get: (id: string) => Item | undefined,
) {
  return Array.from(ids ?? []).flatMap((id) => get(id) ?? []);
}

const goesByPlays = (order: AlbumOrder | TrackOrder) => order === "recently-played";
/** These go by names that aren't in the Track itself. */
const goesByOtherNames = (order: TrackOrder) => order === "album" || order === "artist";

/**
 * What the screens show of the library copy. Each list is worked out when a screen asks for it, and is
 * the same one until something in it changes, so that screens can compare them.
 */
export function makeLibraryViews(
  albums: Kept<Album>,
  tracks: Kept<Track>,
  artists: Kept<LibraryName>,
  onDevice: OnDevice,
  /** Whether it is in a library that this device doesn't list. Its own page still shows it. */
  isHidden: (item: Pick<LibraryName, "libraryId">) => boolean = () => false,
) {
  const listed = <Item extends LibraryName>(items: ReadonlyArray<Item>) =>
    items.filter((item) => !isHidden(item));
  const albumLists = makeMemo<AlbumOrder, ReadonlyArray<Album>>();
  const trackLists = makeMemo<TrackOrder, ReadonlyArray<Track>>();
  const reversedTrackLists = makeMemo<TrackOrder, ReadonlyArray<Track>>();
  const artistLists = makeMemo<LibraryOrder, ReadonlyArray<AlbumGroup>>();
  const genreLists = makeMemo<LibraryOrder, ReadonlyArray<AlbumGroup>>();
  const favouriteLists = makeMemo<LibraryOrder, FavouriteLists>();
  const playlistLists = makeMemo<LibraryOrder, ReadonlyArray<PlaylistWithTracks>>();
  const extendable = makeMemo<string, ReadonlyArray<PlaylistWithTracks>>();
  const playlistTrackLists = makeMemo<string, ReadonlyArray<Track>>();
  const credited = makeMemo<string, ReadonlyArray<LibraryName>>();
  const pages = makeMemo<string, AlbumWithTracks | undefined>();
  let tracksByName: ReadonlyArray<Track> = [];
  let playedHere: Played | undefined;
  let everything:
    | { readonly albums: ReadonlyArray<Album>; readonly tracks: ReadonlyArray<Track> }
    | undefined;
  let tracksByAlbum: Map<string, Array<Track>> | undefined;
  let artistGroups: ReadonlyMap<string, AlbumGroup> | undefined;
  let genreGroups: ReadonlyMap<string, AlbumGroup> | undefined;
  let hiddenArtists: ReadonlySet<string> | undefined;
  let playlistsById: ReadonlyMap<string, PlaylistWithTracks> | undefined;

  const playTimes = () => (playedHere ??= onDevice.played());

  const albumsIn = (order: AlbumOrder): ReadonlyArray<Album> =>
    albumLists.get(order, () =>
      order === "name"
        ? sortByName(listed(albums.all()))
        : sortAlbums(albumsIn("name"), order, playTimes().albums),
    );

  const sorted = (byName: ReadonlyArray<Track>, order: TrackOrder, reversed: boolean) =>
    sortTracks(byName, order, {
      reversed,
      played: playTimes().tracks,
      albumsByName: () => albumsIn("name"),
      artist: artists.get,
    });

  const tracksIn = (order: TrackOrder, reversed = false): ReadonlyArray<Track> =>
    (reversed ? reversedTrackLists : trackLists).get(order, () =>
      order === "name" && !reversed
        ? (tracksByName = sortAgainByName(tracksByName, listed(tracks.all())))
        : sorted(tracksIn("name"), order, reversed),
    );

  function groupTracks() {
    const groups = new Map<string, Array<Track>>();
    for (const track of tracks.all()) addTo(groups, track.albumId, track);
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
    for (const album of listed(albums.all())) note(album.artistIds, album, album.playedAt);
    for (const { artistIds, albumId, playedAt } of listed(tracks.all())) {
      const album = albums.get(albumId);
      if (album) note(artistIds, album, playedAt);
    }
    return new Map(
      artists.all().map((artist) => {
        const byYear = sortAlbums(sortByName(albumsOf.get(artist.id) ?? []), "year");
        return [artist.id, { ...makeGroup(artist, byYear, played.get(artist.id)), albums: byYear }];
      }),
    );
  }

  function groupByGenre() {
    const albumsOf = new Map<string, Array<Album>>();
    const played = new Map<string, number>();
    for (const album of albumsIn("name")) {
      for (const genre of album.genres ?? []) {
        addTo(albumsOf, genre, album);
        noteTime(played, genre, album.playedAt);
      }
    }
    return new Map(
      Array.from(albumsOf, ([genre, inGenre]) => [
        genre,
        { ...makeGroup({ id: genre, title: genre }, inGenre, played.get(genre)), albums: inGenre },
      ]),
    );
  }

  /** Whether all albums of an artist are in libraries that aren't listed. */
  const hasOnlyHidden = (id: string) => {
    hiddenArtists ??= new Set(albums.all().flatMap((one) => (isHidden(one) ? one.artistIds : [])));
    return hiddenArtists.has(id) && artist(id)?.albums.length === 0;
  };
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

  /** Nothing until the playlists are known. */
  const allPlaylists = () =>
    (playlistsById ??=
      onDevice.playlists() &&
      new Map(
        onDevice.playlists()?.map((playlist) => {
          const inLibrary = playlist.trackIds.flatMap((id) => tracks.get(id) ?? []);
          return [
            playlist.id,
            { ...playlist, tracks: inLibrary, durationSeconds: lengthOf(inLibrary) },
          ];
        }),
      ));

  function forgetPlaylists() {
    playlistsById = undefined;
    playlistLists.forget();
    playlistTrackLists.forget();
    extendable.forget();
  }

  return {
    albums: albumsIn,
    /** All albums and Tracks in no order, which takes no time. It is another one once an item has changed. */
    everything: () =>
      (everything ??= {
        albums: listed(albums.all()),
        tracks: listed(tracks.all()),
      }),
    /** When this device last played each album and Track. It is another one once something was played. */
    playTimes,
    playedGroups,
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
          tracks: sortByName(listed(itemsWithIds(ids?.trackIds, tracks.get))),
          albums: sortByName(listed(itemsWithIds(ids?.albumIds, albums.get))),
          artists: sortByName(
            itemsWithIds(ids?.artistIds, artist).filter(({ id }) => !hasOnlyHidden(id)),
          ),
        };
        return {
          tracks: sortItems(shown.tracks, order, playTimes().tracks),
          albums: sortItems(shown.albums, order, playTimes().albums),
          artists: sortItems(shown.artists, order, playedGroups().artists),
        };
      }),
    /** Nothing until the server has said once which there are. */
    playlists: (order: LibraryOrder) => {
      const all = allPlaylists();
      return (
        all &&
        playlistLists.get(order, () => {
          const byName = sortByName(all.values());
          if (order !== "recently-played") return sortItems(byName, order);
          const played = new Map<string, number>();
          for (const { id, tracks: inPlaylist } of byName)
            for (const track of inPlaylist)
              noteTime(played, id, lastPlayed(track, playTimes().tracks));
          return sortItems(byName, order, played);
        })
      );
    },
    /** Those that the listener can add to. `except` is the playlist whose own Tracks would be added. */
    playlistsToExtend: (except?: string): ReadonlyArray<PlaylistWithTracks> =>
      extendable.get(except ?? "", () =>
        sortByName(allPlaylists()?.values() ?? []).filter(
          ({ id, editable }) => editable && id !== except,
        ),
      ),
    playlist: (id: string) => allPlaylists()?.get(id),
    /** The Tracks of a playlist in another order than its own. */
    playlistTracks: (id: string, order: PlaylistOrder, reversed = false): ReadonlyArray<Track> => {
      const own = allPlaylists()?.get(id)?.tracks ?? noTracks;
      if (order === "playlist") return own;
      return playlistTrackLists.get(JSON.stringify([id, order, reversed]), () =>
        sorted(sortByName(own), order, reversed),
      );
    },
    /** An album with the Tracks that have arrived so far. */
    album: (id: string) =>
      pages.get(id, () => {
        const album = albums.get(id);
        tracksByAlbum ??= groupTracks();
        return album && withTracks(album, tracksByAlbum.get(id) ?? []);
      }),
    track: tracks.get,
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
        everything = undefined;
        if (changed.albums) albumLists.forget();
        if (changed.tracks) {
          trackLists.forget();
          reversedTrackLists.forget();
          tracksByAlbum = undefined;
        } else {
          playlistTrackLists.forget();
          trackLists.forget(goesByOtherNames);
          reversedTrackLists.forget(goesByOtherNames);
        }
        if (changed.albums || changed.tracks) pages.forget();
        if (changed.tracks) forgetPlaylists();
        artistGroups = undefined;
        hiddenArtists = undefined;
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
        for (const lists of [albumLists, artistLists, genreLists, favouriteLists])
          lists.forget(goesByPlays);
        playlistLists.forget(goesByPlays);
        for (const lists of [trackLists, reversedTrackLists]) lists.forget(goesByPlays);
        playlistTrackLists.forget();
      },
      favourites: () => favouriteLists.forget(),
      playlists: forgetPlaylists,
    },
  };
}
