import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startBooksAndShows } from "./books-and-shows-library.ts";
import { makePretendCovers } from "./covers.ts";
import { startMusicLibrary } from "./music-library.ts";
import type { Medium } from "./player.ts";
import { fromItsAlbum, makeSearch } from "./search.ts";
import type { SourceStatus } from "./source-connection.ts";
import type {
  Album,
  Book,
  Episode,
  Favourite,
  LibraryName,
  PlaylistSummary,
  Progress,
  Show,
  SpokenItem,
  Track,
} from "./sources.ts";
import { noStorage } from "./storage.ts";

const album = (title: string, artist = "Nobody", more: Partial<Album> = {}): Album => ({
  id: title,
  title,
  artist,
  artistIds: [artist],
  ...more,
});
const track = (title: string, artist = "Nobody", more: Partial<Track> = {}): Track => ({
  id: title,
  title,
  albumId: "Untitled",
  artist,
  artistIds: [artist],
  durationSeconds: 60,
  ...more,
});
const book = (title: string, more: Partial<Book> = {}): Book => ({
  id: title,
  title,
  authors: [],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [],
  updatedAt: 1,
  ...more,
});
const show = (title: string, episodes: ReadonlyArray<string> = [], author?: string): Show => ({
  id: title,
  title,
  ...(author === undefined ? {} : { author }),
  episodes: episodes.map((name): Episode => ({
    id: name,
    title: name,
    showId: title,
    durationSeconds: 1800,
  })),
  episodeCount: episodes.length,
  updatedAt: 1,
});
const heard = (kind: SpokenItem["kind"], id: string, updatedAt: number) => ({
  kind,
  id,
  positionSeconds: 600,
  updatedAt,
  finished: false,
  dismissed: false,
});

/** What the two made-up servers have. */
interface Servers {
  readonly albums?: ReadonlyArray<Album>;
  readonly tracks?: ReadonlyArray<Track>;
  readonly artists?: ReadonlyArray<LibraryName>;
  readonly playlists?: ReadonlyArray<PlaylistSummary>;
  readonly favourites?: ReadonlyArray<Favourite>;
  readonly books?: ReadonlyArray<Book>;
  readonly shows?: ReadonlyArray<Show>;
  readonly progress?: ReadonlyArray<SpokenItem & Progress>;
}

const signedIn = (address: string) =>
  createStore<SourceStatus>(() => ({
    source: { address, username: "fixture" },
    storageUnavailable: false,
  }));
const device = { storage: noStorage, openCovers: () => makePretendCovers };
const resolveCover = () => Effect.succeed(Redacted.make("fixture://cover"));

/** Search over both libraries. */
const openSearch = Effect.fnUntraced(function* (
  {
    albums = [],
    tracks = [],
    artists = [],
    playlists = [],
    favourites = [],
    books = [],
    shows = [],
    progress = [],
  }: Servers,
  /** Happens before the Books arrive. */
  beforeBooks: Effect.Effect<void> = Effect.void,
) {
  let progressNow = progress;
  const connections = {
    music: signedIn("https://music.example"),
    spoken: signedIn("https://books.example"),
  };
  const music = yield* startMusicLibrary(
    {
      readScan: Effect.succeed({ finishedAt: 1, trackCount: tracks.length }),
      readLibrary: Stream.make({ albums, tracks, artists, unreadable: [] }),
      resolveCover,
      readFavourites: Effect.succeed({ items: favourites, unreadable: [] }),
      setFavourite: () => Effect.void,
      readPlaylists: Effect.succeed({ items: playlists, unreadable: [] }),
      readPlaylist: (id) => {
        const found = playlists.find((one) => one.id === id);
        return found ? Effect.succeed({ ...found, trackIds: [] }) : Effect.die("No such playlist");
      },
      addPlaylistTracks: () => Effect.void,
    },
    connections.music,
    device,
  );
  const part = {
    unchanged: [],
    authors: [],
    series: [],
    collections: [],
    unreadable: [],
    share: 1,
  };
  const spoken = yield* startBooksAndShows(
    {
      readBooks: () =>
        Stream.fromEffectDrain(beforeBooks).pipe(Stream.concat(Stream.make({ ...part, books }))),
      readShows: () => Stream.make({ shows, unchanged: [], unreadable: [], share: 1 }),
      readEpisodeNotes: () => Effect.undefined,
      readAllProgress: Effect.sync(() => ({ items: progressNow, unreadable: [] })),
      resolveCover,
    },
    connections.spoken,
    device,
  );
  const search = yield* makeSearch({ music, ...spoken }, connections);
  yield* TestClock.adjust("5 seconds");
  const state = search.state.getState;
  /** Each result as its kind and its name. */
  const shown = () => state().results.map(({ kind, item }) => `${kind} ${item.title}`);
  return {
    connections,
    music,
    state,
    subscribe: search.state.subscribe,
    shown,
    /** Something is heard on another device. */
    hear: Effect.fnUntraced(function* (items: ReadonlyArray<SpokenItem & Progress>) {
      progressNow = items;
      yield* spoken.refresh;
      yield* TestClock.adjust("5 seconds");
    }),
    find: Effect.fnUntraced(function* (words: string, medium?: Medium) {
      yield* search.find(words, medium);
      yield* TestClock.adjust("1 second");
      expect(state().isLooking).toBe(false);
      return shown();
    }),
  };
});

it.effect(
  "the exact name comes first, then what starts with the words, then what contains them",
  () =>
    Effect.gen(function* () {
      const { find } = yield* openSearch({
        albums: [album("In the Night"), album("Nightfall"), album("Night")],
      });
      expect(yield* find("night")).toEqual([
        "album Night",
        "album Nightfall",
        "album In the Night",
      ]);
    }),
);

it.effect("small typos come last, and only small ones count", () =>
  Effect.gen(function* () {
    const { find } = yield* openSearch({
      artists: [{ id: "beatles", title: "The Beatles" }],
      albums: [
        album("Beatless"),
        album("Bee Tales"),
        album("Help!", "Nobody", { artistIds: ["beatles"] }),
        album("1984"),
      ],
    });
    // Two letters that changed places, one too few and one wrong.
    for (const typed of ["beatels", "beatls", "beatlas"])
      expect(yield* find(typed)).toEqual(["artist The Beatles", "album Beatless"]);
    // Halfway through the word, too.
    expect(yield* find("beatel")).toEqual(["artist The Beatles", "album Beatless"]);
    expect(yield* find("baetels")).toEqual([]);
    // Short words and numbers have to be right.
    expect(yield* find("halp")).toEqual(["album Help!"]);
    expect(yield* find("hlp")).toEqual([]);
    expect(yield* find("1985")).toEqual([]);
  }),
);

it.effect("within each step, an item's own name beats those of others", () =>
  Effect.gen(function* () {
    const { find } = yield* openSearch({
      artists: [
        { id: "ann", title: "Ann" },
        { id: "ben", title: "Ben" },
      ],
      albums: [
        album("Duets", "Ann & Ben", { artistIds: ["ann", "ben"] }),
        album("Annals"),
        album("Dear Ann"),
        album("Zoo", "Annika"),
      ],
      books: [
        book("Written", { authors: ["Ann"] }),
        book("Read aloud", { narrators: ["Ann"] }),
        book("One of many", { series: [{ title: "Ann", sequence: "2" }] }),
      ],
      shows: [show("Talks", ["Ann's day"], "Joann")],
    });
    expect(yield* find("ann")).toEqual([
      "artist Ann",
      "author Ann",
      "series Ann",
      "album Duets",
      "book One of many",
      "book Read aloud",
      "book Written",
      "album Annals",
      "episode Ann's day",
      "album Zoo",
      "album Dear Ann",
      "show Talks",
    ]);
  }),
);

it.effect("the words can be in any order, and partly in the artist's name", () =>
  Effect.gen(function* () {
    const { find } = yield* openSearch({
      tracks: [
        track("Yesterday", "The Beatles"),
        track("Yesterday Once More", "Carpenters"),
        track("More Yesterday"),
      ],
    });
    expect(yield* find("beatles yesterday")).toEqual(["track Yesterday"]);
    expect(yield* find("yesterday more")).toEqual([
      "track More Yesterday",
      "track Yesterday Once More",
    ]);
  }),
);

it.effect("capitals, accents and punctuation don't matter", () =>
  Effect.gen(function* () {
    const { find } = yield* openSearch({
      albums: [album("Les Étincelles"), album("Smørrebrød"), album("R&B / Soul"), album("!!!")],
      tracks: [track("Don’t Stop"), track("Remains")],
      artists: [
        { id: "acdc", title: "AC/DC" },
        { id: "rem", title: "R.E.M." },
      ],
      books: [book("Highway", { authors: ["AC/DC"] }), book("Losing", { authors: ["R.E.M."] })],
    });
    expect(yield* find("LES ETINCELLES")).toEqual(["album Les Étincelles"]);
    expect(yield* find("étincelles")).toEqual(["album Les Étincelles"]);
    expect(yield* find("smorrebrod")).toEqual(["album Smørrebrød"]);
    expect(yield* find("dont stop")).toEqual(["track Don’t Stop"]);
    expect(yield* find("don't stop")).toEqual(["track Don’t Stop"]);
    expect(yield* find("r & b soul")).toEqual(["album R&B / Soul"]);
    expect(yield* find("!!!")).toEqual(["album !!!"]);
    for (const typed of ["acdc", "ac dc", "AC/DC"])
      expect(yield* find(typed)).toEqual(["author AC/DC", "book Highway"]);
    // Each of the letters is in other names too.
    for (const typed of ["R.E.M.", "r e m"])
      expect((yield* find(typed)).slice(0, 2)).toEqual(["author R.E.M.", "book Losing"]);
    expect(yield* find("rem")).toEqual(["author R.E.M.", "book Losing", "track Remains"]);
    expect(yield* find("  ")).toEqual([]);
  }),
);

it.effect(
  "between equals, what was played or is a favourite comes first, and then what holds others",
  () =>
    Effect.gen(function* () {
      const { find } = yield* openSearch({
        artists: [{ id: "ann", title: "Tide" }],
        albums: [album("Tide A", "Ann", { artistIds: ["ann"] }), album("Tide B")],
        tracks: [track("Tide C"), track("Tide D"), track("Tide E", "Nobody", { playedAt: 20 })],
        favourites: [{ kind: "track", id: "Tide D" }],
        books: [book("Tide F"), book("Tide G"), book("High Tide")],
        shows: [show("Tide H", ["Tide I", "Tide J"]), show("Tide K")],
        progress: [
          heard("book", "Tide G", 30),
          heard("episode", "Tide J", 10),
          heard("book", "High Tide", 40),
        ],
      });
      expect(yield* find("tide")).toEqual([
        "artist Tide",
        "book Tide G",
        "track Tide E",
        // It was played when its Episode was.
        "show Tide H",
        "episode Tide J",
        "track Tide D",
        "album Tide A",
        "album Tide B",
        "book Tide F",
        "show Tide K",
        "track Tide C",
        "episode Tide I",
        // The match counts for more than when it was played.
        "book High Tide",
      ]);
    }),
);

it.effect("a filter leaves one Medium, and goes with its Source", () =>
  Effect.gen(function* () {
    const { find, state, shown, connections } = yield* openSearch({
      albums: [album("Tide", "Nobody", { genres: ["Tidal"] })],
      playlists: [{ id: "tides", title: "Tides", editable: true, trackCount: 0 }],
      books: [book("Tide", { authors: ["Tidy"], series: [{ title: "Tideland" }] })],
      shows: [show("Tide", ["Tide in"])],
    });
    expect(yield* find("tid")).toHaveLength(8);
    expect(yield* find("tid", "music")).toEqual(["genre Tidal", "album Tide", "playlist Tides"]);
    expect(yield* find("tid", "audiobook")).toEqual([
      "book Tide",
      "series Tideland",
      "author Tidy",
    ]);
    expect(yield* find("tid", "podcast")).toEqual(["show Tide", "episode Tide in"]);
    connections.spoken.setState({ source: undefined });
    yield* TestClock.adjust("2 seconds");
    expect(shown()).toEqual(["genre Tidal", "album Tide", "playlist Tides"]);
    expect(state().isLoading).toBe(false);
  }),
);

it.effect(
  "while a library loads, search has what has arrived, and says that there may be more",
  () =>
    Effect.gen(function* () {
      const { find, state, shown } = yield* openSearch(
        { albums: [album("Tide")], books: [book("Tidal")] },
        Effect.sleep("1 minute"),
      );
      expect(yield* find("tid")).toEqual(["album Tide"]);
      expect(state().isLoading).toBe(true);
      // All of the music is there.
      yield* find("tid", "music");
      expect(state().isLoading).toBe(false);
      yield* find("tid");
      yield* TestClock.adjust("1 minute");
      expect(shown()).toEqual(["book Tidal", "album Tide"]);
      expect(state().isLoading).toBe(false);
    }),
);

it.effect("nothing counts as missing before everything that arrived was looked through", () =>
  Effect.gen(function* () {
    const { find, state, shown, subscribe } = yield* openSearch(
      { books: [book("Tidal")] },
      Effect.sleep("1 minute"),
    );
    expect(yield* find("tidal")).toEqual([]);
    let wasCalledMissing = false;
    subscribe(() => {
      const { results, isLooking, isLoading } = state();
      if (results.length === 0 && !isLooking && !isLoading) wasCalledMissing = true;
    });
    yield* TestClock.adjust("1 minute");
    expect(shown()).toEqual(["book Tidal"]);
    expect(wasCalledMissing).toBe(false);
  }),
);

it.effect("results keep their order while something plays, until Search opens again", () =>
  Effect.gen(function* () {
    const { find, shown, hear } = yield* openSearch({ books: [book("Tide A"), book("Tide B")] });
    expect(yield* find("tide")).toEqual(["book Tide A", "book Tide B"]);
    yield* hear([heard("book", "Tide B", 30)]);
    expect(shown()).toEqual(["book Tide A", "book Tide B"]);
    // Also from letter to letter, which would otherwise have to wait.
    expect(yield* find("tid")).toEqual(["book Tide A", "book Tide B"]);
    expect(yield* find("tid")).toEqual(["book Tide B", "book Tide A"]);
  }),
);

it.effect("a very long list ends after the best matches", () =>
  Effect.gen(function* () {
    const { find, state } = yield* openSearch({
      tracks: Array.from({ length: 1000 }, (_, index) => track(`Song ${index}`)),
      albums: [album("The Song")],
      books: [book("Song")],
    });
    const found = yield* find("song");
    expect(found).toHaveLength(200);
    expect(state().hasMore).toBe(true);
    expect(found.slice(0, 4)).toEqual([
      "book Song",
      "track Song 0",
      "track Song 1",
      "track Song 2",
    ]);
    expect(found.at(-1)).toBe("track Song 198");
  }),
);

it.effect("a Track plays with the rest of its album", () =>
  Effect.gen(function* () {
    const tracks = [
      track("Second", "Ann", { albumId: "Tide", trackNumber: 2 }),
      track("First", "Ann", { albumId: "Tide", trackNumber: 1 }),
      track("Alone", "Ann", { albumId: "Gone" }),
    ] as const;
    const { music, find } = yield* openSearch({ albums: [album("Tide")], tracks });
    expect(yield* find("second")).toEqual(["track Second"]);
    expect(fromItsAlbum(music, tracks[0])).toEqual([[tracks[1], tracks[0]], 1]);
    expect(fromItsAlbum(music, tracks[2])).toEqual([[tracks[2]], 0]);
  }),
);
