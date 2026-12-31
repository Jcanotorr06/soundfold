import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { startBooksAndShows } from "./books-and-shows-library.ts";
import { startCore } from "./core.ts";
import { makePretendCovers } from "./covers.ts";
import { type JustAddedItem, makeHome, type PickUpItem } from "./home.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { startMusicLibrary } from "./music-library.ts";
import { makeNotices } from "./notices.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { Settings } from "./settings.ts";
import type { SourceStatus } from "./source-connection.ts";
import {
  type Album,
  type Book,
  BooksAndShowsSource,
  type Episode,
  MusicSource,
  type PlaylistSummary,
  type Progress,
  type Show,
  type SpokenItem,
  type Track,
} from "./sources.ts";
import { SpokenOnDevice, type SpokenSettings } from "./spoken-places.ts";
import { noStorage, type StorageService } from "./storage.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Long enough after 1970 for something to have been heard before. */
const TODAY = 100 * DAY;

const track = (id: string, albumId = "album"): Track => ({
  id,
  title: `Track ${id}`,
  albumId,
  artist: "Artist",
  artistIds: ["artist"],
  durationSeconds: 60,
});
const album = (id: string, addedAt?: number): Album => ({
  id,
  title: `Album ${id}`,
  artist: "Artist",
  artistIds: ["artist"],
  ...(addedAt === undefined ? {} : { addedAt }),
});
const book = (id: string, more: Partial<Book> = {}): Book => ({
  id,
  title: `Book ${id}`,
  authors: ["Author"],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [],
  updatedAt: 1,
  ...more,
});
const episode = (id: string, showId: string, more: Partial<Episode> = {}): Episode => ({
  id,
  title: `Episode ${id}`,
  showId,
  durationSeconds: 1800,
  ...more,
});
const show = (id: string, episodes: ReadonlyArray<Episode>): Show => ({
  id,
  title: `Show ${id}`,
  episodes,
  episodeCount: episodes.length,
  updatedAt: 1,
});
const heard = (
  kind: SpokenItem["kind"],
  id: string,
  updatedAt: number,
  more: Partial<Progress> = {},
) => ({
  kind,
  id,
  positionSeconds: 600,
  updatedAt,
  finished: false,
  dismissed: false,
  ...more,
});

/** What the two made-up servers have. */
interface Servers {
  readonly albums?: ReadonlyArray<Album>;
  readonly tracks?: ReadonlyArray<Track>;
  readonly playlists?: ReadonlyArray<PlaylistSummary>;
  readonly books?: ReadonlyArray<Book>;
  readonly shows?: ReadonlyArray<Show>;
  readonly progress?: ReadonlyArray<SpokenItem & Progress>;
}

const signedIn = (address: string) =>
  createStore<SourceStatus>(() => ({
    source: { address, username: "Émile" },
    storageUnavailable: false,
  }));

const openCovers = () => makePretendCovers;
const resolveCover = () => Effect.succeed(Redacted.make("fixture://cover"));

/** The app with both Sources, once their libraries are there. */
const openApp = Effect.fnUntraced(function* (
  { albums = [], tracks = [], playlists = [], books = [], shows = [], progress = [] }: Servers,
  storage: StorageService = noStorage,
  /** Happens before the Books arrive. */
  beforeBooks: Effect.Effect<void> = Effect.void,
) {
  if ((yield* Clock.currentTimeMillis) < TODAY) yield* TestClock.setTime(TODAY);
  const music = signedIn("https://music.example");
  const spoken = signedIn("https://books.example");
  const musicLibrary = yield* startMusicLibrary(
    {
      readScan: Effect.succeed({ finishedAt: 1, trackCount: tracks.length }),
      readLibrary: Stream.make({ albums, tracks, artists: [], unreadable: [] }),
      resolveCover,
      readPlaylists: Effect.succeed({ items: playlists, unreadable: [] }),
      readPlaylist: (id) =>
        Effect.succeed({
          id,
          title: id,
          editable: true,
          trackCount: 0,
          ...playlists.find((one) => one.id === id),
          trackIds: [],
        }),
      addPlaylistTracks: () => Effect.void,
    },
    music,
    { storage, openCovers },
  );
  const spokenLibrary = yield* startBooksAndShows(
    {
      readBooks: () => {
        const part = {
          unchanged: [],
          authors: [],
          series: [],
          collections: [],
          unreadable: [],
          share: 1,
        };
        return Stream.make({ ...part, books: books.slice(0, 1), share: 0.25 }).pipe(
          Stream.concat(Stream.fromEffectDrain(beforeBooks)),
          Stream.concat(Stream.make({ ...part, books })),
        );
      },
      readShows: () => Stream.make({ shows, unchanged: [], unreadable: [], share: 1 }),
      readEpisodeNotes: () => Effect.undefined,
      readAllProgress: Effect.succeed({ items: progress, unreadable: [] }),
      resolveCover,
    },
    spoken,
    { storage, openCovers },
  );
  const device = yield* makePretendPlayer;
  const notices = yield* makeNotices;
  const settings = createStore<SpokenSettings & Pick<Settings, "replayGain">>(() => ({
    replayGain: "automatic",
    bookSpeed: 1,
    bookBackSeconds: 15,
    bookForwardSeconds: 30,
    showSpeed: 1,
    showBackSeconds: 15,
    showForwardSeconds: 30,
    goBackOnResume: false,
  }));
  const media = { files: [{ url: Redacted.make("fixture://file"), durationSeconds: 60 }] } as const;
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(MusicSource, { resolveTrack: () => Effect.succeed(media) }),
    Effect.provideService(BooksAndShowsSource, { resolveSpoken: () => Effect.succeed(media) }),
    Effect.provideService(MusicOnDevice, {
      connection: music,
      covers: musicLibrary.covers,
      deviceName: () => "Pixel 9",
      storage,
      settings,
      notices,
    }),
    Effect.provideService(SpokenOnDevice, {
      connection: spoken,
      library: spokenLibrary,
      storage,
      settings,
      notices,
    }),
  );
  const home = makeHome({ music: musicLibrary, ...spokenLibrary }, core.state, { music, spoken });
  // The Books can take longer than that.
  const libraries = [musicLibrary, spokenLibrary.shows];
  while (libraries.some(({ state }) => state.getState().status !== "whole"))
    yield* TestClock.adjust("1 second");
  return {
    home,
    music,
    spoken,
    state: core.state.getState,
    ...core.commands.player,
    /** Plays for so many seconds, as time also passes. */
    listen: Effect.fnUntraced(function* (seconds: number) {
      for (let second = 0; second < seconds; second += 1) {
        yield* TestClock.adjust("1 second");
        yield* device.advance(1);
        yield* TestClock.adjust(0);
      }
    }),
  };
});

const pickedUp = (items: ReadonlyArray<PickUpItem>) =>
  items.map((item) => {
    switch (item.kind) {
      case "queue":
        return `Queue at ${item.queue.track.title}`;
      case "book":
        return item.book.title;
      case "episode":
        return item.episode.title;
    }
  });

it.effect("Pick up again mixes Books, Episodes and Recent Queues, the latest heard first", () =>
  Effect.gen(function* () {
    const app = yield* openApp({
      books: [
        book("yesterday"),
        book("last week"),
        book("unbegun"),
        book("finished"),
        book("dismissed"),
      ],
      shows: [show("signal", [episode("today", "signal"), episode("unheard", "signal")])],
      progress: [
        heard("book", "last week", TODAY - 7 * DAY),
        heard("book", "yesterday", TODAY - DAY),
        heard("book", "finished", TODAY - 1, { finished: true }),
        heard("book", "dismissed", TODAY - 1, { dismissed: true }),
        heard("episode", "today", TODAY + 30 * MINUTE),
      ],
    });
    yield* app.playAlbum([track("first")]);
    yield* app.listen(6);
    yield* TestClock.adjust("1 hour");
    yield* app.playAlbum([track("second")]);
    yield* app.listen(6);
    // The first Queue was replaced after the Episode was heard, but heard before it.
    expect(pickedUp(app.home.pickUpAgain())).toEqual([
      "Episode today",
      "Queue at Track first",
      "Book yesterday",
      "Book last week",
    ]);
  }),
);

it.effect("Pick up again leaves out what is current or Parked, also right after a restart", () =>
  Effect.gen(function* () {
    const servers: Servers = {
      books: [book("tides"), book("light")],
      shows: [show("signal", [episode("pilot", "signal"), episode("tenth", "signal")])],
      progress: [
        heard("book", "tides", TODAY - DAY),
        heard("book", "light", TODAY - 2 * DAY),
        heard("episode", "pilot", TODAY - 3 * DAY),
        heard("episode", "tenth", TODAY - 4 * DAY),
      ],
    };
    const storage = yield* makePretendStorage;
    const app = yield* openApp(servers, storage);
    yield* app.playEpisode("tenth");
    yield* app.listen(6);
    yield* app.playBook("light");
    yield* app.listen(6);
    expect(pickedUp(app.home.pickUpAgain())).toEqual(["Book tides", "Episode pilot"]);

    // What is current is found a little later, and must not be offered here meanwhile.
    const offered: Array<string> = [];
    const again = yield* openApp(servers, {
      ...storage,
      read: (key) =>
        key.area === "places" ? Effect.delay(storage.read(key), "20 seconds") : storage.read(key),
    });
    again.home.subscribe(() => offered.push(...pickedUp(again.home.pickUpAgain())));
    yield* TestClock.adjust("10 minutes");
    expect(pickedUp(again.home.pickUpAgain())).toEqual(["Book tides", "Episode pilot"]);
    expect(offered).not.toContain("Book light");
    expect(offered).not.toContain("Episode tenth");
  }),
);

it.effect("Pick up again leaves out the next Book of a series while Home offers it", () =>
  Effect.gen(function* () {
    const volume = (id: string, sequence: string) =>
      book(id, { series: [{ title: "The Atlas", sequence }] });
    const app = yield* openApp(
      {
        books: [volume("one", "1"), volume("two", "2"), book("tides")],
        progress: [heard("book", "two", TODAY - DAY), heard("book", "tides", TODAY - 2 * DAY)],
      },
      yield* makePretendStorage,
    );
    yield* app.playBook("one");
    yield* app.listen(1);
    expect(pickedUp(app.home.pickUpAgain())).toEqual(["Book two", "Book tides"]);
    yield* app.markFinished({ kind: "book", id: "one" }, true);
    expect(pickedUp(app.home.pickUpAgain())).toEqual(["Book tides"]);
  }),
);

const added = (items: ReadonlyArray<JustAddedItem>) =>
  items.map((item) => (item.kind === "album" ? item.album : item.book).title);

it.effect("Just added has the 20 newest albums and Books together", () =>
  Effect.gen(function* () {
    const { home } = yield* openApp({
      albums: Array.from({ length: 15 }, (_, day) => album(`${day * 2}`, day * 2)),
      books: [
        ...Array.from({ length: 15 }, (_, day) => book(`${day * 2 + 1}`, { addedAt: day * 2 + 1 })),
        book("of unknown age"),
      ],
    });
    const titles = added(home.justAdded());
    expect(titles).toHaveLength(20);
    expect(titles.slice(0, 3)).toEqual(["Book 29", "Album 28", "Book 27"]);
    expect(titles.at(-1)).toBe("Album 10");
  }),
);

it.effect("New Episodes are the unstarted ones of the last 30 days, the newest first", () =>
  Effect.gen(function* () {
    const { home } = yield* openApp({
      shows: [
        show("signal", [
          episode("old", "signal", { publishedAt: TODAY - 31 * DAY }),
          episode("recent", "signal", { publishedAt: TODAY - 29 * DAY }),
          episode("begun", "signal", { publishedAt: TODAY - DAY }),
        ]),
        show("tide", [episode("newest", "tide", { publishedAt: TODAY - 2 * DAY })]),
      ],
      progress: [heard("episode", "begun", TODAY)],
    });
    expect(home.newEpisodes().map(({ id }) => id)).toEqual(["newest", "recent"]);
  }),
);

const playlist = (title: string, more: Partial<PlaylistSummary> = {}): PlaylistSummary => ({
  id: title,
  title,
  editable: true,
  trackCount: 0,
  ...more,
});

it.effect("other people's playlists don't appear", () =>
  Effect.gen(function* () {
    const { home } = yield* openApp({
      playlists: [
        playlist("Walks"),
        playlist("Theirs", { owner: "Zoé", editable: false }),
        playlist("Evenings"),
      ],
    });
    expect(home.playlists().map(({ title }) => title)).toEqual(["Evenings", "Walks"]);
  }),
);

it.effect("a list stays the same one until something in it changes", () =>
  Effect.gen(function* () {
    const { home, ...app } = yield* openApp({
      albums: [album("1", 1)],
      tracks: [track("a")],
      books: [book("tides")],
      shows: [show("tide", [episode("newest", "tide", { publishedAt: TODAY })])],
      progress: [heard("book", "tides", TODAY - DAY)],
      playlists: [playlist("Walks")],
    });
    const lists = () => [
      home.pickUpAgain(),
      home.newEpisodes(),
      home.justAdded(),
      home.playlists(),
    ];
    yield* app.playAlbum([track("a")]);
    const before = lists();
    expect(before.map((list) => list.length)).toEqual([1, 1, 2, 1]);
    yield* app.listen(12);
    for (const [at, list] of lists().entries()) expect(list).toBe(before[at]);
  }),
);

it.effect("a list stays the same one while a Book or an Episode that isn't in it plays", () =>
  Effect.gen(function* () {
    const { home, ...app } = yield* openApp({
      albums: [album("1", 1)],
      books: [book("tides"), book("light")],
      shows: [
        show("tide", [
          episode("newest", "tide", { publishedAt: TODAY }),
          episode("pilot", "tide"),
          episode("begun", "tide"),
        ]),
      ],
      progress: [
        heard("book", "tides", TODAY - DAY),
        heard("episode", "begun", TODAY - DAY),
        heard("book", "light", TODAY - DAY),
        heard("episode", "pilot", TODAY - DAY),
      ],
    });
    const lists = () => [home.pickUpAgain(), home.newEpisodes(), home.justAdded()];
    for (const play of [app.playBook("light"), app.playEpisode("pilot")]) {
      yield* play;
      yield* app.listen(6);
      const before = lists();
      yield* app.listen(12);
      for (const [at, list] of lists().entries()) expect(list).toBe(before[at]);
    }
  }),
);

it.effect("a Queue to pick up again is as far as it was heard, not as its current Track goes", () =>
  Effect.gen(function* () {
    const app = yield* openApp({});
    yield* app.playAlbum([track("a"), track("b")]);
    yield* app.listen(30);
    yield* app.playAlbum([track("c")]);
    const shares = app.home.pickUpAgain().map((item) => (item.kind === "queue" ? item.share : 0));
    // Half of the first of two Tracks, give or take the last few seconds.
    expect(shares).toEqual([expect.closeTo(0.25, 1)]);
  }),
);

it.effect("what came from a Source leaves with it, and the rest of Home stays", () =>
  Effect.gen(function* () {
    const { home, music, spoken, ...app } = yield* openApp({
      albums: [album("1", 1)],
      books: [book("tides", { addedAt: 2 })],
      shows: [show("tide", [episode("newest", "tide", { publishedAt: TODAY })])],
      progress: [heard("book", "tides", TODAY - DAY)],
      playlists: [playlist("Walks")],
    });
    yield* app.playAlbum([track("a")]);
    yield* app.playAlbum([track("b")]);
    const { source } = spoken.getState();
    spoken.setState({ source: undefined });
    yield* TestClock.adjust("1 second");
    expect(pickedUp(home.pickUpAgain())).toEqual(["Queue at Track a"]);
    expect(home.newEpisodes()).toEqual([]);
    expect(added(home.justAdded())).toEqual(["Album 1"]);
    expect(home.playlists()).toHaveLength(1);

    spoken.setState({ source });
    music.setState({ source: undefined });
    yield* TestClock.adjust("1 minute");
    expect(pickedUp(home.pickUpAgain())).toEqual(["Book tides"]);
    expect(home.newEpisodes()).toHaveLength(1);
    expect(added(home.justAdded())).toEqual(["Book tides"]);
    expect(home.playlists()).toEqual([]);
  }),
);

it.effect("a tap in Pick up again resumes what was tapped, and a double tap counts once", () =>
  Effect.gen(function* () {
    const { home, state, ...app } = yield* openApp({
      books: [book("tides"), book("light")],
      shows: [show("signal", [episode("pilot", "signal")])],
      progress: [
        heard("book", "tides", TODAY - DAY),
        heard("episode", "pilot", TODAY - 2 * DAY),
        heard("book", "light", TODAY - 3 * DAY),
      ],
    });
    yield* app.playAlbum([track("a"), track("b")], 1);
    yield* app.listen(6);
    yield* TestClock.adjust("1 minute");
    yield* app.playAlbum([track("c")]);
    yield* app.listen(1);
    const tapFirst = Effect.suspend(() => {
      const [item] = home.pickUpAgain();
      return item ? app.pickUp(item) : Effect.void;
    });

    expect(pickedUp(home.pickUpAgain())[0]).toBe("Queue at Track b");
    yield* tapFirst;
    expect(state().player).toMatchObject({ status: "playing", item: { id: "b" } });
    // The Queue that was replaced is now where the tapped one was.
    yield* tapFirst;
    expect(state().player.item?.id).toBe("b");

    yield* app.listen(6);
    const tides = home.pickUpAgain().find(({ id }) => id === "tides");
    yield* tides ? app.pickUp(tides) : Effect.void;
    expect(state().player).toMatchObject({ item: { id: "tides" }, positionSeconds: 600 });
    // The music is on a line now, which can be under the finger.
    yield* app.resume("music");
    expect(state().player.item?.id).toBe("tides");

    yield* app.listen(6);
    const pilot = home.pickUpAgain().find(({ id }) => id === "pilot");
    yield* pilot ? app.pickUp(pilot) : Effect.void;
    expect(state().player).toMatchObject({ item: { id: "pilot" }, positionSeconds: 600 });
    expect(pickedUp(home.pickUpAgain())).toEqual(["Queue at Track c", "Book light"]);
  }),
);

it.effect("one slow Source holds up nothing else, and Home says how much has arrived", () =>
  Effect.gen(function* () {
    const { home, spoken } = yield* openApp(
      {
        albums: [album("1", 1)],
        books: [book("tides", { addedAt: 2 }), book("light", { addedAt: 3 })],
        shows: [show("tide", [episode("newest", "tide", { publishedAt: TODAY })])],
      },
      undefined,
      Effect.sleep("5 minutes"),
    );
    expect(added(home.justAdded())).toEqual(["Book tides", "Album 1"]);
    expect(home.newEpisodes()).toHaveLength(1);
    // Two of the three are there, and a quarter of the Books.
    expect(home.loadingShare()).toBe(0.75);

    const { source } = spoken.getState();
    spoken.setState({ source: undefined });
    expect(home.loadingShare()).toBeUndefined();
    spoken.setState({ source });
    yield* TestClock.adjust("10 minutes");
    expect(home.loadingShare()).toBeUndefined();
    expect(added(home.justAdded())).toEqual(["Book light", "Book tides", "Album 1"]);
  }),
);
