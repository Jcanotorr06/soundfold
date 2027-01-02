import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { makePretendCovers } from "./covers.ts";
import { startMusicLibrary } from "./music-library.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Album,
  type Favourite,
  type LibraryName,
  type MusicLibraryPart,
  type Playlist,
  SourceFailure,
  type Track,
} from "./sources.ts";

const artists: ReadonlyArray<LibraryName> = [
  { id: "ann", title: "Ann", coverId: "ann-picture" },
  { id: "band", title: "The Band", sortTitle: "band" },
  { id: "guest", title: "A Guest" },
  // Navidrome also lists people who only wrote or produced something.
  { id: "writer", title: "Writer" },
];
const album = (id: string, artistId: string, more: Partial<Album>): Album => ({
  id,
  title: `Album ${id}`,
  coverId: `cover-${id}`,
  artist: artists.find((artist) => artist.id === artistId)?.title ?? "",
  artistIds: [artistId],
  ...more,
});
const albums = [
  album("1", "ann", { year: 2001, addedAt: 3, genres: ["Folk"], playedAt: 50 }),
  album("2", "ann", { year: 2010, addedAt: 1, genres: ["Folk", "R&B / Soul"] }),
  album("3", "band", { addedAt: 2, genres: ["R&B / Soul"] }),
];
const track = (id: string, albumId: string, more: Partial<Track> = {}): Track => {
  const { artist = "", artistIds = [] } = albums.find((one) => one.id === albumId) ?? {};
  return { id, title: id, albumId, artist, artistIds, durationSeconds: 60, ...more };
};
const tracks = [
  track("Zoo", "1", { trackNumber: 1, addedAt: 3, durationSeconds: 200, playedAt: 50 }),
  track("Moss 10", "1", { trackNumber: 2, addedAt: 3 }),
  track("Moss 2", "2", { trackNumber: 1, addedAt: 1, durationSeconds: 90 }),
  track("Elm", "3", {
    trackNumber: 1,
    addedAt: 2,
    artist: "A Guest",
    artistIds: ["guest"],
    durationSeconds: 90,
  }),
];

const part = (more: Partial<MusicLibraryPart>): MusicLibraryPart => ({
  tracks: [],
  albums: [],
  artists: [],
  unreadable: [],
  ...more,
});

const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});

/** The library as it is once everything has arrived. */
const open = Effect.fnUntraced(function* (
  favourites: ReadonlyArray<Favourite> = [],
  playlists: ReadonlyArray<Playlist> = [],
) {
  const account = { address: "https://music.example", username: "fixture" };
  const lastPlayed = new Map<string, number>();
  const server = { isAway: false, refused: 0 };
  const answer = <A>(reply: A) =>
    Effect.suspend(() => {
      if (!server.isAway) return Effect.succeed(reply);
      server.refused += 1;
      return Effect.fail(new SourceFailure({ reason: "unreachable" }));
    });
  const connection = createStore<SourceStatus>(() => ({
    source: account,
    storageUnavailable: false,
  }));
  const library = yield* startMusicLibrary(
    {
      readScan: answer({ finishedAt: 1, trackCount: tracks.length }),
      readLibrary: Stream.fromEffect(answer(part({ artists, albums, tracks }))),
      resolveCover: (id: string) => Effect.succeed(Redacted.make(`fixture://${id}`)),
      readFavourites: Effect.succeed({ items: favourites, unreadable: [] }),
      setFavourite: () => Effect.void,
      reportPlay: (id: string, playedAt: number) =>
        Effect.sync(() => void lastPlayed.set(id, playedAt)),
      readLastPlayedAt: (id: string) => Effect.sync(() => lastPlayed.get(id)),
      readPlaylists: answer({ items: playlists, unreadable: [] }),
      readPlaylist: (id: string) =>
        Effect.fromNullishOr(playlists.find((one) => one.id === id)).pipe(Effect.orDie),
      addPlaylistTracks: () => Effect.void,
    },
    connection,
    { storage: yield* makePretendStorage, openCovers: () => makePretendCovers },
  );
  yield* until(
    () =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined &&
      library.playlists("name") !== undefined,
  );
  const play = (id: string, playedAt: number) => {
    const played = tracks.find((one) => one.id === id);
    return played && library.plays
      ? library.plays.record(account, played, playedAt)
      : Effect.die("Nothing to play");
  };
  return { ...library, play, server };
});

/** What is on the device, which a test can change. */
function makeDownloaded(...trackIds: ReadonlyArray<string>) {
  const store = createStore(() => ({ trackIds: new Set(trackIds) }));
  return {
    downloadedIds: () => store.getState().trackIds,
    subscribe: store.subscribe,
    have: (...ids: ReadonlyArray<string>) => store.setState({ trackIds: new Set(ids) }),
  };
}

const titles = (items: ReadonlyArray<LibraryName> | undefined) => items?.map(({ title }) => title);

it.effect("artists have the albums that credit them, also through a single Track", () =>
  Effect.gen(function* () {
    const library = yield* open();
    expect(titles(library.artists("name"))).toEqual(["Ann", "The Band", "A Guest"]);
    expect(titles(library.artist("ann")?.albums)).toEqual(["Album 2", "Album 1"]);
    expect(titles(library.artist("guest")?.albums)).toEqual(["Album 3"]);
    // Nothing in the library names them, but a favourite or a link can still lead there.
    expect(library.artist("writer")).toMatchObject({ title: "Writer", albums: [] });
    expect(library.artist("nobody")).toBeUndefined();
  }),
);

it.effect("an artist shows their own picture, or else the cover of their latest album", () =>
  Effect.gen(function* () {
    const library = yield* open();
    expect(library.artist("ann")).toMatchObject({
      coverId: "ann-picture",
      pictureId: "ann-picture",
    });
    expect(library.artist("band")?.coverId).toBeUndefined();
    expect(library.artist("band")?.pictureId).toBe("cover-3");
  }),
);

it.effect("genres come from the albums, by name", () =>
  Effect.gen(function* () {
    const library = yield* open();
    expect(titles(library.genres("name"))).toEqual(["Folk", "R&B / Soul"]);
    expect(titles(library.genre("R&B / Soul")?.albums)).toEqual(["Album 2", "Album 3"]);
    expect(library.genre("Polka")).toBeUndefined();
  }),
);

it.effect("every view sorts by recently added", () =>
  Effect.gen(function* () {
    const library = yield* open();
    expect(titles(library.artists("recently-added"))).toEqual(["Ann", "The Band", "A Guest"]);
    expect(titles(library.genres("recently-added"))).toEqual(["Folk", "R&B / Soul"]);
    expect(titles(library.tracks("recently-added"))).toEqual(["Moss 10", "Zoo", "Elm", "Moss 2"]);
  }),
);

it.effect("every view sorts by the latest of the server's and the device's plays", () =>
  Effect.gen(function* () {
    const library = yield* open([
      { kind: "artist", id: "ann" },
      { kind: "artist", id: "guest" },
    ]);
    expect(titles(library.artists("recently-played"))).toEqual(["Ann", "The Band", "A Guest"]);
    expect(titles(library.genres("recently-played"))).toEqual(["Folk", "R&B / Soul"]);
    expect(titles(library.tracks("recently-played"))).toEqual(["Zoo", "Elm", "Moss 2", "Moss 10"]);
    expect(titles(library.favouriteLists("recently-played").artists)).toEqual(["Ann", "A Guest"]);

    const elm = library.tracks("name")[0];
    const lastPlayed = () => elm && library.lastPlayedAt(elm);
    expect(lastPlayed()).toBeUndefined();
    yield* library.play("Elm", 100);
    const after = () => {
      expect(lastPlayed()).toBe(100);
      expect(titles(library.tracks("recently-played"))).toEqual([
        "Elm",
        "Zoo",
        "Moss 2",
        "Moss 10",
      ]);
      // Both the artist of the album and the one of the Track.
      expect(titles(library.artists("recently-played"))).toEqual(["The Band", "A Guest", "Ann"]);
      expect(titles(library.genres("recently-played"))).toEqual(["R&B / Soul", "Folk"]);
      expect(titles(library.favouriteLists("recently-played").artists)).toEqual(["A Guest", "Ann"]);
    };
    after();
    // Also once the server has it, because the copy only changes after a scan.
    yield* TestClock.adjust("1 minute");
    after();
  }),
);

it.effect("Tracks sort by each column, both ways", () =>
  Effect.gen(function* () {
    const library = yield* open();
    expect(titles(library.tracks("name"))).toEqual(["Elm", "Moss 2", "Moss 10", "Zoo"]);
    expect(titles(library.tracks("name", true))).toEqual(["Zoo", "Moss 10", "Moss 2", "Elm"]);
    expect(titles(library.tracks("artist"))).toEqual(["Moss 2", "Moss 10", "Zoo", "Elm"]);
    // The other way round, equals stay in order of name.
    expect(titles(library.tracks("artist", true))).toEqual(["Elm", "Moss 2", "Moss 10", "Zoo"]);
    // Within an album, the order on the record.
    expect(titles(library.tracks("album"))).toEqual(["Zoo", "Moss 10", "Moss 2", "Elm"]);
    expect(titles(library.tracks("album", true))).toEqual(["Elm", "Moss 2", "Zoo", "Moss 10"]);
    expect(titles(library.tracks("length"))).toEqual(["Moss 10", "Elm", "Moss 2", "Zoo"]);
    // Those that were never played come last both ways.
    expect(titles(library.tracks("recently-played", true))?.[0]).toBe("Zoo");
  }),
);

it.effect("artists can be favourites, and every list of favourites sorts", () =>
  Effect.gen(function* () {
    const library = yield* open([
      { kind: "artist", id: "guest" },
      { kind: "artist", id: "ann" },
      { kind: "artist", id: "writer" },
      { kind: "album", id: "2" },
      { kind: "album", id: "1" },
      { kind: "track", id: "Moss 2" },
      { kind: "track", id: "Zoo" },
    ]);
    const byName = library.favouriteLists("name");
    expect(titles(byName.artists)).toEqual(["Ann", "A Guest", "Writer"]);
    expect(titles(byName.albums)).toEqual(["Album 1", "Album 2"]);
    expect(titles(byName.tracks)).toEqual(["Moss 2", "Zoo"]);
    const added = library.favouriteLists("recently-added");
    expect(titles(added.artists)).toEqual(["Ann", "A Guest", "Writer"]);
    expect(titles(added.albums)).toEqual(["Album 1", "Album 2"]);
    expect(titles(added.tracks)).toEqual(["Zoo", "Moss 2"]);
  }),
);

it.effect(
  "lists stay the same until something in them changes, so that screens can compare them",
  () =>
    Effect.gen(function* () {
      const library = yield* open();
      const [byName, played, ann] = [
        library.tracks("name"),
        library.tracks("recently-played"),
        library.artist("ann"),
      ];
      expect(library.artistsOf(["ann", "writer", "nobody"])).toBe(
        library.artistsOf(["ann", "writer", "nobody"]),
      );
      expect(titles(library.artistsOf(["ann", "nobody"]))).toEqual(["Ann"]);
      yield* library.play("Elm", 100);
      expect(library.tracks("name")).toBe(byName);
      expect(library.artist("ann")).toBe(ann);
      expect(library.tracks("recently-played")).not.toBe(played);
    }),
);

const playlist = (id: string, trackIds: ReadonlyArray<string>): Playlist => ({
  id,
  title: id,
  trackIds,
  trackCount: trackIds.length,
  editable: true,
});

it.effect("with only what is Downloaded, every view has what holds some of it, and only that", () =>
  Effect.gen(function* () {
    const library = yield* open(
      [
        { kind: "track", id: "Zoo" },
        { kind: "track", id: "Elm" },
        { kind: "album", id: "1" },
        { kind: "album", id: "3" },
        { kind: "artist", id: "ann" },
        { kind: "artist", id: "guest" },
      ],
      [playlist("Mixed", ["Elm", "Zoo", "Moss 2", "Zoo"]), playlist("Away", ["Elm"])],
    );
    // An album with one of its two Tracks, and another whole one.
    const only = yield* library.onlyDownloaded(makeDownloaded("Zoo", "Moss 2", "no longer there"));
    expect(titles(only.albums("name"))).toEqual(["Album 1", "Album 2"]);
    expect(titles(only.albums("year"))).toEqual(["Album 2", "Album 1"]);
    expect(only.album("1")).toMatchObject({ tracks: [{ id: "Zoo" }], durationSeconds: 200 });
    expect(only.album("3")).toBeUndefined();
    expect(titles(only.tracks("name"))).toEqual(["Moss 2", "Zoo"]);
    expect(titles(only.tracks("recently-added"))).toEqual(["Zoo", "Moss 2"]);
    expect(titles(only.artists("name"))).toEqual(["Ann"]);
    expect(titles(only.genres("name"))).toEqual(["Folk", "R&B / Soul"]);
    expect(titles(only.genre("R&B / Soul")?.albums)).toEqual(["Album 2"]);
    expect(titles(only.playlists("name"))).toEqual(["Mixed"]);
    expect(titles(only.playlist("Mixed")?.tracks)).toEqual(["Zoo", "Moss 2", "Zoo"]);
    const favourites = only.favouriteLists("name");
    expect(titles(favourites.tracks)).toEqual(["Zoo"]);
    expect(titles(favourites.albums)).toEqual(["Album 1"]);
    expect(titles(favourites.artists)).toEqual(["Ann"]);
    // The library itself still has everything.
    expect(titles(library.album("1")?.tracks)).toEqual(["Zoo", "Moss 10"]);
    expect(library.albums("name")).toHaveLength(3);
  }),
);

it.effect("groups with something Downloaded keep the order of the whole library", () =>
  Effect.gen(function* () {
    const library = yield* open([], [playlist("A", ["Moss 2"]), playlist("B", ["Elm", "Zoo"])]);
    yield* library.play("Moss 2", 60);
    yield* library.play("Elm", 100);
    const only = yield* library.onlyDownloaded(makeDownloaded("Moss 2", "Zoo"));
    // What was played last of it isn't Downloaded.
    expect(titles(only.playlists("recently-played"))).toEqual(["B", "A"]);
    expect(only.playlists("recently-played")).toBe(only.playlists("recently-played"));
    yield* library.play("Moss 2", 200);
    expect(titles(only.playlists("recently-played"))).toEqual(["A", "B"]);
  }),
);

it.effect("a refresh that fails keeps the library and what is Downloaded of it", () =>
  Effect.gen(function* () {
    const library = yield* open([], [playlist("Mixed", ["Elm", "Zoo"])]);
    const only = yield* library.onlyDownloaded(makeDownloaded("Zoo"));
    library.server.isAway = true;
    yield* library.checkAll;
    yield* library.refreshEdits;
    yield* TestClock.adjust("1 millis");
    // The library and the playlists.
    expect(library.server.refused).toBe(2);
    expect(library.albums("name")).toHaveLength(3);
    expect(titles(only.albums("name"))).toEqual(["Album 1"]);
    expect(titles(only.playlist("Mixed")?.tracks)).toEqual(["Zoo"]);
  }),
);

it.effect("what is Downloaded or removed joins and leaves those views at once", () =>
  Effect.gen(function* () {
    const library = yield* open();
    const downloaded = makeDownloaded("Zoo");
    const only = yield* library.onlyDownloaded(downloaded);
    let heard = 0;
    only.state.subscribe(() => (heard += 1));
    const before = only.albums("name");
    expect(titles(before)).toEqual(["Album 1"]);

    downloaded.have("Zoo", "Elm");
    expect(heard).toBe(1);
    expect(titles(only.albums("name"))).toEqual(["Album 1", "Album 3"]);
    // The artist of one Track of somebody else's album.
    expect(titles(only.artists("name"))).toEqual(["Ann", "The Band", "A Guest"]);
    downloaded.have();
    expect(only.albums("name")).toEqual([]);
    expect(only.genres("name")).toEqual([]);

    downloaded.have("Zoo", "Elm");
    const played = only.tracks("recently-played");
    expect(titles(played)).toEqual(["Zoo", "Elm"]);
    expect(only.tracks("recently-played")).toBe(played);
    yield* library.play("Elm", 100);
    expect(titles(only.tracks("recently-played"))).toEqual(["Elm", "Zoo"]);
  }),
);
