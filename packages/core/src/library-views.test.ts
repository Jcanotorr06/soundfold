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
import type { Album, Favourite, LibraryName, MusicLibraryPart, Track } from "./sources.ts";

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
const open = Effect.fnUntraced(function* (favourites: ReadonlyArray<Favourite> = []) {
  const account = { address: "https://music.example", username: "fixture" };
  const lastPlayed = new Map<string, number>();
  const connection = createStore<SourceStatus>(() => ({
    source: account,
    storageUnavailable: false,
  }));
  const library = yield* startMusicLibrary(
    {
      readScan: Effect.succeed({ finishedAt: 1, trackCount: tracks.length }),
      readLibrary: Stream.succeed(part({ artists, albums, tracks })),
      resolveCover: (id: string) => Effect.succeed(Redacted.make(`fixture://${id}`)),
      readFavourites: Effect.succeed({ items: favourites, unreadable: [] }),
      setFavourite: () => Effect.void,
      reportPlay: (id: string, playedAt: number) =>
        Effect.sync(() => void lastPlayed.set(id, playedAt)),
      readLastPlayedAt: (id: string) => Effect.sync(() => lastPlayed.get(id)),
    },
    connection,
    { storage: yield* makePretendStorage, openCovers: () => makePretendCovers },
  );
  yield* until(
    () =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined,
  );
  const play = (id: string, playedAt: number) => {
    const played = tracks.find((one) => one.id === id);
    return played && library.plays
      ? library.plays.record(account, played, playedAt)
      : Effect.die("Nothing to play");
  };
  return { ...library, play };
});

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
