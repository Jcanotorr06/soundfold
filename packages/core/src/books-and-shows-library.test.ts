import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { chaptersOf } from "./book-views.ts";
import { startBooksAndShows } from "./books-and-shows-library.ts";
import { makePretendCovers } from "./covers.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import { type FollowedSettings, withLibraryHidden } from "./server-libraries.ts";
import type { Settings } from "./settings.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import {
  type Book,
  type BooksLibraryPart,
  type Episode,
  type Progress,
  type Show,
  type ShowsLibraryPart,
  SourceFailure,
  type SpokenItem,
} from "./sources.ts";
import { bookItem, episodeItem } from "./spoken-items.ts";
import type { StorageService } from "./storage.ts";

const book = (id: string, more: Partial<Book> = {}): Book => ({
  id,
  title: `Book ${id}`,
  authors: ["Ana Núñez"],
  narrators: [],
  series: [],
  durationSeconds: 3600,
  chapters: [],
  updatedAt: 1,
  ...more,
});
const part = (more: Partial<BooksLibraryPart>): BooksLibraryPart => ({
  books: [],
  unchanged: [],
  authors: [],
  series: [],
  collections: [],
  unreadable: [],
  share: 1,
  ...more,
});
const DAY = 86_400_000;
const episode = (id: string, more: Partial<Episode> = {}): Episode => ({
  id,
  title: `Episode ${id}`,
  showId: "show",
  durationSeconds: 600,
  ...more,
});
const show = (id: string, episodes: ReadonlyArray<Episode>, more: Partial<Show> = {}): Show => ({
  id,
  title: `Show ${id}`,
  episodes: episodes.map((one) => ({ ...one, showId: id })),
  episodeCount: episodes.length,
  updatedAt: 1,
  ...more,
});
const showsPart = (more: Partial<ShowsLibraryPart>): ShowsLibraryPart => ({
  shows: [],
  unchanged: [],
  unreadable: [],
  share: 1,
  ...more,
});
const listenedTo = (
  id: string,
  more: Partial<Progress & SpokenItem> = {},
): Progress & SpokenItem => ({
  kind: "book",
  id,
  positionSeconds: 60,
  updatedAt: 1,
  finished: false,
  dismissed: false,
  ...more,
});

/** A server whose Books and mishaps a test can change. */
function makeServer() {
  const server = {
    parts: [part({ books: [book("1"), book("2")] })] as ReadonlyArray<BooksLibraryPart>,
    /** Fails after the parts that it still sends. */
    failure: undefined as SourceFailure["reason"] | undefined,
    reads: 0,
    /** The Books that the device said it had, each time. */
    known: [] as Array<ReadonlyArray<string>>,
    shows: [showsPart({})] as ReadonlyArray<ShowsLibraryPart>,
    showReads: 0,
    notes: "" as string | undefined,
    progress: [] as ReadonlyArray<Progress & SpokenItem>,
    progressFailure: undefined as SourceFailure["reason"] | undefined,
    progressReads: 0,
    /** What a new device gets first. */
    booksForHome: [] as ReadonlyArray<BooksLibraryPart>,
    showsForHome: [] as ReadonlyArray<ShowsLibraryPart>,
    homeReads: 0,
    /** Which Shows the device had already. */
    knownForHome: [] as Array<ReadonlyArray<string>>,
    /** Since when an Episode had to be published. */
    since: undefined as number | undefined,
    /** Happens before the whole library arrives. */
    beforeReading: Effect.void,
    failShows: false,
  };
  const source = {
    readBooks: (known: (id: string) => Book | undefined) =>
      Stream.suspend(() => {
        server.reads += 1;
        server.known.push(["1", "2", "3"].filter((id) => known(id)));
        const { failure } = server;
        return Stream.fromEffectDrain(server.beforeReading).pipe(
          Stream.concat(Stream.fromIterable(server.parts)),
          Stream.concat(
            failure ? Stream.fail(new SourceFailure({ reason: failure })) : Stream.empty,
          ),
        );
      }),
    readShows: (_known: (id: string) => Show | undefined) =>
      Stream.suspend(() => {
        server.showReads += 1;
        return Stream.concat(
          Stream.fromEffectDrain(server.beforeReading),
          Stream.concat(
            Stream.fromIterable(server.shows),
            server.failShows
              ? Stream.fail(new SourceFailure({ reason: "unreachable" }))
              : Stream.empty,
          ),
        );
      }),
    readBooksForHome: Stream.suspend(() => {
      server.homeReads += 1;
      return Stream.fromIterable(server.booksForHome);
    }),
    readShowsForHome: (publishedSince: number, known: (id: string) => Show | undefined) =>
      Stream.suspend(() => {
        server.knownForHome.push(["signal"].filter((id) => known(id)));
        server.since = publishedSince;
        return Stream.fromIterable(server.showsForHome);
      }),
    readEpisodeNotes: () => Effect.sync(() => server.notes),
    readAllProgress: Effect.suspend(() => {
      server.progressReads += 1;
      return server.progressFailure
        ? Effect.fail(new SourceFailure({ reason: server.progressFailure }))
        : Effect.succeed({ items: server.progress, unreadable: [] });
    }),
    resolveCover: (id: string) => Effect.succeed(Redacted.make(`fixture://${id}`)),
  };
  return { server, source };
}

const account = { address: "https://books.example", username: "fixture" };

const start = Effect.fnUntraced(function* (
  source: ReturnType<typeof makeServer>["source"],
  storage: StorageService,
  signedIn: SourceDetails = account,
  settings?: FollowedSettings,
) {
  const connection = createStore<SourceStatus>(() => ({
    source: signedIn,
    storageUnavailable: false,
  }));
  const { books, shows, ...both } = yield* startBooksAndShows(source, connection, {
    storage,
    openCovers: () => makePretendCovers,
    ...(settings && { settings }),
  });
  return { ...books, shows, ...both };
});
type Library = Effect.Success<ReturnType<typeof start>>;

/** Lets time pass until the library, or the server, is where the test needs it. */
const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});
const whole = (library: Library) => until(() => library.state.getState().status === "whole");
const titles = (items: ReadonlyArray<{ readonly title: string }>) =>
  items.map(({ title }) => title);
const idsOf = (items: ReadonlyArray<{ readonly id: string }>) => items.map(({ id }) => id);
const shown = (library: Library) => titles(library.books("name"));

/** What a first run leaves in storage. */
const makeStoredCopy = Effect.fnUntraced(function* (
  source: ReturnType<typeof makeServer>["source"],
) {
  const storage = yield* makePretendStorage;
  yield* Effect.scoped(Effect.flatMap(start(source, storage), whole));
  return storage;
});

it.effect("Books arrive, and are there after a restart without asking again within the hour", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    const again = yield* start(source, storage);
    yield* whole(again);
    expect(shown(again)).toEqual(["Book 1", "Book 2"]);
    expect(server.reads).toBe(1);
  }),
);

it.effect("a new device has the Books and Shows for Home before the libraries arrive", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    yield* TestClock.setTime(100 * DAY);
    server.booksForHome = [part({ books: [book("2"), book("gone")], share: 0 })];
    server.showsForHome = [
      showsPart({ shows: [show("signal", [episode("a", { publishedAt: 99 * DAY })])], share: 0 }),
    ];
    server.progress = [listenedTo("2")];
    server.beforeReading = Effect.sleep("1 minute");
    const storage = yield* makePretendStorage;
    const library = yield* start(source, storage);
    yield* until(() => server.reads > 0 && server.showReads > 0);
    expect(library.unfinished().map(({ book: { title } }) => title)).toEqual(["Book 2"]);
    expect(idsOf(library.shows.newEpisodes("published"))).toEqual(["a"]);
    expect(server.since).toBe(70 * DAY);
    expect(library.state.getState()).toMatchObject({ status: "loading", share: 0 });

    yield* whole(library);
    // What the whole library doesn't have was only there because it came first.
    expect(shown(library)).toEqual(["Book 1", "Book 2"]);

    yield* TestClock.adjust("61 minutes");
    yield* whole(yield* start(source, storage));
    yield* until(() => server.reads > 1);
    expect(server.homeReads).toBe(1);
  }),
);

it.effect(
  "what Home needs is asked for once, however often the library has to be tried again",
  () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      server.booksForHome = [part({ books: [book("2")], share: 0 })];
      server.failure = "unreachable";
      const storage = yield* makePretendStorage;
      yield* start(source, storage);
      yield* until(() => server.reads > 2);
      expect(server.homeReads).toBe(1);
    }),
);

it.effect("a first load that was cut short goes on from the Shows that had arrived", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makePretendStorage;
    server.shows = [showsPart({ shows: [show("signal", [episode("a")])], share: 0.5 })];
    server.failShows = true;
    const running = yield* Scope.make();
    const library = yield* start(source, storage).pipe(Scope.provide(running));
    yield* until(() => server.showReads > 0 && library.shows.show("signal") !== undefined);
    yield* Scope.close(running, Exit.void);
    yield* start(source, storage);
    yield* until(() => server.knownForHome.length > 1);
    expect(server.knownForHome).toEqual([[], ["signal"]]);
  }),
);

it.effect("after an hour a changed Book changes in place, and one that is gone leaves", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    yield* TestClock.adjust("61 minutes");
    server.parts = [part({ unchanged: ["1"] }), part({ books: [book("3")] })];
    const library = yield* start(source, storage);
    yield* until(() => shown(library).includes("Book 3") && !shown(library).includes("Book 2"));
    expect(shown(library)).toEqual(["Book 1", "Book 3"]);
    const goneFor = (owner: SourceDetails) =>
      ["1", "2", "3"].filter((id) => library.isGone(id, owner));
    expect(goneFor(account)).toEqual(["2"]);
    // While accounts change, this copy says nothing about the other one's Books.
    expect(goneFor({ ...account, address: "https://other.example" })).toEqual([]);
    // The Source reads only what the device doesn't have yet.
    expect(server.known).toEqual([[], ["1", "2"]]);
  }),
);

for (const [name, mishap] of [
  [
    "a reply that fails halfway",
    { parts: [part({ unchanged: ["1"] })], failure: "server-error" as const },
  ],
  ["an unexpectedly empty reply", { parts: [part({})] }],
  [
    "an item without an ID that can't be read",
    { parts: [part({ unchanged: ["1"], unreadable: [undefined] })] },
  ],
  ["a Book that can't be read", { parts: [part({ unchanged: ["1"], unreadable: ["2"] })] }],
] as const) {
  it.effect(`${name} never removes anything`, () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const storage = yield* makeStoredCopy(source);
      yield* TestClock.adjust("61 minutes");
      Object.assign(server, mishap);
      const library = yield* start(source, storage);
      yield* until(() => server.reads > 1);
      yield* TestClock.adjust("1 minute");
      expect(shown(library)).toEqual(["Book 1", "Book 2"]);
      expect(["1", "2"].filter((id) => library.isGone(id, account))).toEqual([]);
    }),
  );
}

it.effect("while the app is open, the lists are read again once an hour", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    for (const _ of Array.from({ length: 5 })) {
      yield* TestClock.adjust("10 minutes");
      // Coming back to the app is no reason to read them more often.
      yield* library.setForeground(false);
      yield* library.setForeground(true);
    }
    expect([server.reads, server.showReads]).toEqual([1, 1]);
    server.parts = [part({ books: [book("3")] })];
    yield* TestClock.adjust("15 minutes");
    expect(shown(library)).toEqual(["Book 3"]);
    expect([server.reads, server.showReads]).toEqual([2, 2]);
  }),
);

it.effect("a full check doesn't wait for the hour", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.parts = [part({ books: [book("3")] })];
    yield* library.checkAll;
    expect(shown(library)).toEqual(["Book 3"]);
    expect(server.showReads).toBe(2);
  }),
);

/** A server that says when its libraries change, and what became of the connections to it. */
const makeLiveServer = Effect.gen(function* () {
  const { server, source } = makeServer();
  const live = { opened: 0, open: 0, failure: undefined as SourceFailure["reason"] | undefined };
  const events = yield* PubSub.unbounded<void>();
  const cut = yield* PubSub.unbounded<void>();
  const libraryChanges = Effect.gen(function* () {
    live.opened += 1;
    if (live.failure) return yield* new SourceFailure({ reason: live.failure });
    yield* Effect.acquireRelease(
      Effect.sync(() => (live.open += 1)),
      () => Effect.sync(() => (live.open -= 1)),
    );
    const heard = yield* PubSub.subscribe(events);
    const lost = yield* PubSub.subscribe(cut);
    return Stream.merge(
      Stream.fromSubscription(heard),
      Stream.fromEffect(
        Effect.andThen(
          PubSub.take(lost),
          Effect.fail(new SourceFailure({ reason: "unreachable" })),
        ),
      ),
    );
  });
  return {
    server,
    live,
    source: { ...source, libraryChanges },
    change: PubSub.publish(events, undefined),
    cut: PubSub.publish(cut, undefined),
  };
});

it.effect("a change on the server is read soon, and many changes at once only once", () =>
  Effect.gen(function* () {
    const { server, source, change } = yield* makeLiveServer;
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.parts = [part({ unchanged: ["1", "2"] }), part({ books: [book("3")] })];
    for (const _ of Array.from({ length: 50 })) {
      yield* change;
      yield* TestClock.adjust("100 millis");
    }
    yield* TestClock.adjust("20 seconds");
    expect(shown(library)).toEqual(["Book 1", "Book 2", "Book 3"]);
    expect([server.reads, server.showReads]).toEqual([2, 2]);
    // A scan that goes on is followed about once a minute.
    for (const _ of Array.from({ length: 60 })) {
      yield* change;
      yield* TestClock.adjust("5 seconds");
    }
    expect(server.reads).toBeGreaterThan(5);
    expect(server.reads).toBeLessThan(9);
  }),
);

it.effect(
  "changes are followed only while the app is open, and again after a lost connection",
  () =>
    Effect.gen(function* () {
      const { live, server, source, change, cut } = yield* makeLiveServer;
      const library = yield* start(source, yield* makePretendStorage);
      yield* whole(library);
      yield* until(() => live.open === 1);
      yield* library.setForeground(false);
      yield* until(() => live.open === 0);
      yield* TestClock.adjust("30 minutes");
      expect(live.opened).toBe(1);
      yield* library.setForeground(true);
      yield* until(() => live.open === 1);

      live.failure = "unreachable";
      yield* cut;
      yield* TestClock.adjust("20 minutes");
      expect(live.opened).toBeLessThan(15);
      live.failure = undefined;
      yield* until(() => live.open === 1);
      const { reads } = server;
      yield* change;
      yield* until(() => server.reads > reads);
      // The library itself never failed.
      expect(library.state.getState().status).toBe("whole");
    }),
);

it.effect("a first read that was cut off goes on with the Books that are missing", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makePretendStorage;
    server.parts = [part({ books: [book("1")], share: 0.5 })];
    server.failure = "unreachable";
    yield* Effect.scoped(
      Effect.gen(function* () {
        const library = yield* start(source, storage);
        yield* until(() => shown(library).length === 1);
        expect(library.state.getState()).toMatchObject({ status: "loading", share: 0.5 });
      }),
    );
    const before = server.known.length;
    const again = yield* start(source, storage);
    yield* until(() => server.known.length > before);
    expect(server.known[before]).toEqual(["1"]);
    expect(shown(again)).toEqual(["Book 1"]);
  }),
);

it.effect("another account never sees the first one's Books", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.progress = [listenedTo("1")];
    const storage = yield* makeStoredCopy(source);
    server.parts = [part({ books: [book("3")] })];
    server.progress = [];
    const library = yield* start(source, storage, { ...account, username: "other" });
    yield* whole(library);
    expect(shown(library)).toEqual(["Book 3"]);
    expect(library.unfinished()).toEqual([]);
  }),
);

it.effect("an author or a series in two of the server's libraries is one", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.parts = [
      part({
        books: [
          book("1", { series: [{ title: "The Voyages", sequence: "10" }], addedAt: 1 }),
          book("2", {
            authors: ["ana núñez", "Ben Ode"],
            series: [{ title: "The Voyages", sequence: "2" }],
            addedAt: 5,
            coverId: "two",
          }),
          book("3", { series: [{ title: "The Voyages" }] }),
        ],
        authors: [
          { id: "a-in-one", title: "Ana Núñez" },
          { id: "a-in-other", title: "Ana Núñez", coverId: "portrait" },
          { id: "nobody", title: "Without Books" },
        ],
        series: [{ id: "s", title: "The Voyages", sortTitle: "Voyages, The" }],
      }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);

    expect(titles(library.authors("name"))).toEqual(["Ana Núñez", "Ben Ode"]);
    const [ana, ben] = library.authors("name");
    expect(titles(ana?.books ?? [])).toEqual(["Book 1", "Book 2", "Book 3"]);
    expect(ana).toMatchObject({ coverId: "portrait", pictureId: "portrait", addedAt: 5 });
    // Only borrowed, so the page stays neutral.
    expect(ben).toMatchObject({ pictureId: "two" });
    expect(ben?.coverId).toBeUndefined();
    expect(library.author(ana?.id ?? "")).toBe(ana);

    const [voyages] = library.series("name");
    // By number, and those without one last.
    expect(titles(voyages?.books ?? [])).toEqual(["Book 2", "Book 1", "Book 3"]);
    expect(voyages?.sortTitle).toBe("Voyages, The");
    expect(titles(library.authorsOf(["ana núñez", "Ben Ode"]))).toEqual(["Ana Núñez", "Ben Ode"]);
  }),
);

it.effect("a library that is hidden on this device leaves browsing and Home", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const settings = createStore<Pick<Settings, "hiddenLibraries">>(() => ({
      hiddenLibraries: [],
    }));
    const adults = { id: "adults", title: "Adults" };
    const children = { id: "children", title: "Children" };
    server.parts = [
      part({
        libraries: [adults, children],
        books: [
          book("1", { libraryId: "adults", authors: ["Ana"] }),
          book("2", { libraryId: "children", authors: ["Ben"] }),
        ],
        collections: [
          { id: "both", title: "Both", bookIds: ["1", "2"] },
          { id: "small", title: "Small", bookIds: ["2"] },
        ],
      }),
    ];
    const publishedAt = 0;
    server.shows = [
      showsPart({
        libraries: [
          { id: "news", title: "News" },
          { id: "tales", title: "Tales" },
        ],
        shows: [
          show("daily", [episode("a", { libraryId: "news", publishedAt })], { libraryId: "news" }),
          show(
            "bedtime",
            [
              episode("b", { libraryId: "tales", publishedAt }),
              episode("c", { libraryId: "tales", publishedAt }),
            ],
            { libraryId: "tales" },
          ),
        ],
      }),
    ];
    server.progress = [listenedTo("2"), listenedTo("c", { kind: "episode" })];
    const library = yield* start(source, yield* makePretendStorage, account, settings);
    yield* whole(library);
    yield* until(() => library.shows.unfinished().length > 0 && library.unfinished().length > 0);

    const hide = (from: { serverLibraries: typeof library.serverLibraries }, title: string) => {
      const one = from.serverLibraries().find((known) => known.title === title);
      if (one) settings.setState(withLibraryHidden(settings.getState().hiddenLibraries, one, true));
    };
    hide(library, "Children");
    expect(shown(library)).toEqual(["Book 1"]);
    expect(titles(library.authors("name"))).toEqual(["Ana"]);
    expect(library.collections("name").map(({ books }) => titles(books))).toEqual([["Book 1"]]);
    expect(library.unfinished()).toEqual([]);
    expect(library.book("2")).toBeDefined();
    // The Shows have libraries of their own.
    expect(titles(library.shows.shows("name"))).toEqual(["Show bedtime", "Show daily"]);

    hide(library.shows, "Tales");
    expect(titles(library.shows.shows("name"))).toEqual(["Show daily"]);
    expect(idsOf(library.shows.newEpisodes("published"))).toEqual(["a"]);
    expect(library.shows.unfinished()).toEqual([]);
    expect(idsOf(library.shows.episodesOf("bedtime"))).toHaveLength(2);
  }),
);

it.effect("a collection keeps its own order, and one without a Book to hear isn't shown", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.parts = [
      part({
        books: [book("1"), book("2")],
        collections: [
          { id: "winter", title: "Winter", bookIds: ["2", "ebook", "1"] },
          { id: "ebooks", title: "Ebooks", bookIds: ["ebook"] },
        ],
      }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    expect(titles(library.collections("name"))).toEqual(["Winter"]);
    expect(titles(library.collection("winter")?.books ?? [])).toEqual(["Book 2", "Book 1"]);
  }),
);

it.effect(
  "unfinished Books come latest first, without those Dismissed, finished or not begun",
  () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const ids = ["old", "new", "finished", "dismissed", "untouched"];
      server.parts = [part({ books: ids.map((id) => book(id)) })];
      server.progress = [
        listenedTo("old", { updatedAt: 1, positionSeconds: 900 }),
        listenedTo("new", { updatedAt: 9 }),
        listenedTo("finished", { finished: true, updatedAt: 10 }),
        listenedTo("dismissed", { dismissed: true }),
        listenedTo("untouched", { positionSeconds: 0 }),
        listenedTo("gone from the server"),
        listenedTo("episode", { kind: "episode" }),
      ];
      const library = yield* start(source, yield* makePretendStorage);
      yield* until(() => library.unfinished().length > 0);
      yield* whole(library);
      expect(library.unfinished().map(({ book: { id }, share }) => [id, share])).toEqual([
        ["new", 60 / 3600],
        ["old", 900 / 3600],
      ]);
      expect(
        library
          .books("recently-played")
          .slice(0, 2)
          .map(({ id }) => id),
      ).toEqual(["finished", "new"]);
    }),
);

it.effect("progress is read again on coming back to the app, and stays while it can't be", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.progress = [listenedTo("1")];
    const storage = yield* makeStoredCopy(source);
    server.progressFailure = "unreachable";
    const library = yield* start(source, storage);
    yield* until(() => server.progressReads > 1);
    expect(library.unfinished().map(({ book: { id } }) => id)).toEqual(["1"]);

    server.progressFailure = undefined;
    server.progress = [listenedTo("2")];
    yield* library.setForeground(true);
    yield* until(() => library.unfinished()[0]?.book.id === "2");
    // On another device it was finished meanwhile.
    server.progress = [listenedTo("2", { finished: true })];
    yield* library.setForeground(true);
    yield* until(() => library.unfinished().length === 0);
  }),
);

it.effect("Books don't wait for progress, nor progress for Books", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(
      { ...source, readAllProgress: Effect.never },
      yield* makePretendStorage,
    );
    yield* whole(library);
    expect(shown(library)).toHaveLength(2);

    const storage = yield* makeStoredCopy(source);
    yield* TestClock.adjust("61 minutes");
    server.progress = [listenedTo("1")];
    const other = yield* start({ ...source, readBooks: () => Stream.never }, storage);
    yield* until(() => other.unfinished().length === 1);
  }),
);

it("a Chapter lasts until the next one, and the last until the end of the Book", () => {
  const chapters = [
    { title: "One", startSeconds: 0 },
    { title: "Two", startSeconds: 40 },
    // Some files have Chapters that begin after the audio ends.
    { title: "Three", startSeconds: 130 },
  ];
  expect(chaptersOf(book("1", { durationSeconds: 100, chapters }))).toMatchObject([
    { title: "One", durationSeconds: 40 },
    { title: "Two", durationSeconds: 90 },
    { title: "Three", durationSeconds: 0 },
  ]);
});

const showsWhole = ({ shows }: Library) => until(() => shows.state.getState().status === "whole");

it.effect("a Show lists its Episodes newest first, and can leave out the finished ones", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.shows = [
      showsPart({
        shows: [
          show("a", [
            episode("undated"),
            episode("old", { publishedAt: 1 * DAY }),
            // It got to the server first, which doesn't matter.
            episode("new", { publishedAt: 9 * DAY, addedAt: 1 }),
            episode("middle", { publishedAt: 5 * DAY, addedAt: 2 }),
          ]),
          show("b", [episode("other", { publishedAt: 7 * DAY })]),
        ],
      }),
    ];
    server.progress = [
      listenedTo("middle", { kind: "episode", finished: true, positionSeconds: 0 }),
      listenedTo("old", { kind: "episode", positionSeconds: 150 }),
      // A Book can't have an Episode's progress.
      listenedTo("new", { finished: true }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* showsWhole(library);
    yield* until(() => library.shows.unfinished().length > 0);
    const { shows } = library;
    expect(idsOf(shows.episodesOf("a"))).toEqual(["new", "middle", "old", "undated"]);
    expect(idsOf(shows.episodesOf("a", true))).toEqual(["new", "old", "undated"]);
    expect(idsOf(shows.othersThan({ id: "middle", showId: "a" }))).toEqual([
      "new",
      "old",
      "undated",
    ]);
    expect(shows.episode("old")).toMatchObject({
      show: { id: "a", title: "Show a" },
      heard: { finished: false, share: 0.25, secondsLeft: 450 },
    });
    expect(shows.episode("new")?.heard).toBeUndefined();
  }),
);

it.effect("new Episodes are from the last 30 days and weren't started", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(100 * DAY);
    const { server, source } = makeServer();
    server.shows = [
      showsPart({
        shows: [
          show("a", [
            episode("begun", { publishedAt: 99 * DAY }),
            episode("finished", { publishedAt: 99 * DAY }),
            episode("recent", { publishedAt: 72 * DAY, addedAt: 5 }),
            // It was just Fetched.
            episode("old", { publishedAt: 69 * DAY, addedAt: 100 * DAY }),
            episode("undated", { addedAt: 100 * DAY }),
            // Its feed has a wrong date.
            episode("future", { publishedAt: 9000 * DAY }),
          ]),
          show("b", [episode("Newest", { title: "Zebra", publishedAt: 98 * DAY, addedAt: 1 })]),
        ],
      }),
    ];
    server.progress = [
      listenedTo("begun", { kind: "episode" }),
      listenedTo("finished", { kind: "episode", finished: true, positionSeconds: 0 }),
      listenedTo("recent", { kind: "episode", positionSeconds: 0 }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* showsWhole(library);
    yield* until(() => library.shows.unfinished().length > 0);
    const { shows } = library;
    expect(titles(shows.newEpisodes("published"))).toEqual(["Zebra", "Episode recent"]);
    expect(titles(shows.newEpisodes("name"))).toEqual(["Episode recent", "Zebra"]);
    expect(titles(shows.newEpisodes("recently-added"))).toEqual(["Episode recent", "Zebra"]);

    // Someone who comes back to the app days later doesn't find it there any more.
    yield* TestClock.adjust("3 days");
    yield* library.setForeground(true);
    yield* until(() => shows.newEpisodes("published").length === 1);
    expect(titles(shows.newEpisodes("published"))).toEqual(["Zebra"]);
  }),
);

it.effect("unfinished Episodes of any Show come latest first, without those Dismissed", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const ids = ["early", "late", "finished", "dismissed", "untouched"];
    server.shows = [
      showsPart({
        shows: [
          show("quiet", [episode("later")], { title: "A Quiet Hour", addedAt: 9 }),
          show(
            "signal",
            ids.map((id) => episode(id)),
            { title: "The Signal", addedAt: 1 },
          ),
          show("empty", [], { title: "Empty" }),
        ],
      }),
    ];
    server.progress = [
      listenedTo("early", { kind: "episode", updatedAt: 3 }),
      listenedTo("late", { kind: "episode", updatedAt: 9 }),
      listenedTo("later", { kind: "episode", updatedAt: 5 }),
      listenedTo("finished", { kind: "episode", finished: true, updatedAt: 10 }),
      listenedTo("dismissed", { kind: "episode", dismissed: true }),
      listenedTo("untouched", { kind: "episode", positionSeconds: 0 }),
      listenedTo("gone from the server", { kind: "episode" }),
      listenedTo("1"),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* showsWhole(library);
    yield* until(() => library.shows.unfinished().length > 0);
    const { shows } = library;
    expect(shows.unfinished().map(({ id }) => id)).toEqual(["late", "later", "early"]);
    expect(titles(shows.shows("name"))).toEqual(["Empty", "A Quiet Hour", "The Signal"]);
    expect(titles(shows.shows("recently-played"))[0]).toBe("The Signal");
    expect(titles(shows.shows("recently-added"))[0]).toBe("A Quiet Hour");
  }),
);

it.effect("a Show that changed loses the Episodes that are gone, and the others stay", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.shows = [
      showsPart({ shows: [show("a", [episode("1"), episode("2")]), show("b", [episode("3")])] }),
    ];
    server.progress = [listenedTo("3", { kind: "episode" })];
    const storage = yield* makePretendStorage;
    yield* Effect.scoped(Effect.flatMap(start(source, storage), showsWhole));

    // Within the hour they are there without asking again, with how far each was heard.
    yield* Effect.scoped(
      Effect.gen(function* () {
        const library = yield* start(source, storage);
        yield* showsWhole(library);
        yield* until(() => library.shows.unfinished().length === 1);
        expect(titles(library.shows.shows("name"))).toEqual(["Show a", "Show b"]);
        expect(server.showReads).toBe(1);
      }),
    );

    yield* TestClock.adjust("61 minutes");
    server.shows = [
      showsPart({ unchanged: ["b"] }),
      showsPart({ shows: [show("a", [episode("2"), episode("4")], { updatedAt: 2 })] }),
    ];
    const library = yield* start(source, storage);
    yield* until(() => library.shows.episode("4") !== undefined);
    expect(library.shows.episode("1")).toBeUndefined();
    expect(library.shows.isGone({ id: "1", showId: "a" }, account)).toBe(true);
    expect(library.shows.isGone({ id: "2", showId: "a" }, account)).toBe(false);
    expect(titles(library.shows.episodesOf("a"))).toEqual(["Episode 2", "Episode 4"]);
    expect(titles(library.shows.episodesOf("b"))).toEqual(["Episode 3"]);
  }),
);

it.effect("Shows don't wait for Books, and another account never sees them", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.shows = [showsPart({ shows: [show("a", [episode("1")])] })];
    const storage = yield* makePretendStorage;
    yield* Effect.scoped(
      Effect.flatMap(start({ ...source, readBooks: () => Stream.never }, storage), showsWhole),
    );
    server.shows = [showsPart({ shows: [show("b", [episode("2")])] })];
    const library = yield* start(source, storage, { ...account, username: "other" });
    yield* showsWhole(library);
    expect(titles(library.shows.shows("name"))).toEqual(["Show b"]);
    expect(library.shows.episode("1")).toBeUndefined();
  }),
);

it.effect("notes are read when they are asked for, and an Episode can have none", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const library = yield* start(source, yield* makePretendStorage);
    server.notes = "<p>Hello<script>alert(1)</script></p>";
    expect(yield* library.shows.readNotes(episode("1"))).toEqual([
      { kind: "paragraph", content: [{ text: "Hello" }] },
    ]);
    server.notes = undefined;
    expect(yield* library.shows.readNotes(episode("1"))).toEqual([]);
  }),
);

it.effect("a Book of several files and an Episode of a Show are each one item to play", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const authors = ["Ana Núñez", "Ben Ode"];
    server.parts = [part({ books: [book("1", { authors, parts: [1800, 1800] })] })];
    server.shows = [showsPart({ shows: [show("tides", [episode("9", { coverId: "slack" })])] })];
    const library = yield* start(source, yield* makePretendStorage);
    yield* until(() => library.shows.episode("9") !== undefined);
    const skips = { backSeconds: 10, forwardSeconds: 60 };
    expect(yield* bookItem(library, "1", { speed: 1.5, skips })).toEqual({
      id: "1",
      medium: "audiobook",
      title: "Book 1",
      secondLine: "Ana Núñez, Ben Ode",
      durationSeconds: 3600,
      parts: [1800, 1800],
      gainDb: 0,
      speed: 1.5,
      skips,
    });
    const item = yield* episodeItem(library.shows, "9", { speed: 1 });
    expect(item).toMatchObject({
      id: "9",
      showId: "tides",
      medium: "podcast",
      secondLine: "Show tides",
      speed: 1,
    });
    expect(item?.cover).toBeDefined();
    expect(yield* bookItem(library, "gone", { speed: 1 })).toBeUndefined();
  }),
);

it.effect(
  "tells which Episodes were finished since, but not all that ever were on a new device",
  () =>
    Effect.gen(function* () {
      const { server, source } = makeServer();
      const finished = (id: string) => listenedTo(id, { kind: "episode", finished: true });
      server.progress = [finished("long ago"), listenedTo("begun", { kind: "episode" })];
      const library = yield* start(source, yield* makePretendStorage);
      const told: Array<string> = [];
      yield* library.shows.finished.pipe(
        Stream.runForEach((id) => Effect.sync(() => told.push(id))),
        Effect.forkScoped({ startImmediately: true }),
      );
      yield* until(() => library.shows.progress("begun") !== undefined);
      expect(told).toEqual([]);
      server.progress = [finished("long ago"), finished("begun"), finished("new"), listenedTo("1")];
      yield* library.refresh;
      yield* until(() => told.length > 1);
      expect(told).toEqual(["begun", "new"]);
    }),
);

it.effect("one of the server's libraries that is suddenly empty keeps its Books", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const libraries = [
      { id: "adults", title: "Adults" },
      { id: "children", title: "Children" },
    ];
    const adult = book("1", { libraryId: "adults" });
    server.parts = [
      part({
        libraries,
        books: [adult, book("2", { libraryId: "children" }), book("3", { libraryId: "adults" })],
        series: [{ id: "tales", title: "Tales" }],
      }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    server.parts = [part({ libraries, unchanged: ["1"] })];
    yield* library.checkAll;
    expect(shown(library)).toEqual(["Book 1", "Book 2"]);
    expect(library.isGone("4", account)).toBe(false);
    // A library that the server doesn't list anymore isn't one that is empty.
    server.parts = [part({ libraries: libraries.slice(0, 1), unchanged: ["1"] })];
    yield* library.checkAll;
    expect(shown(library)).toEqual(["Book 1"]);
    expect(library.isGone("2", account)).toBe(true);
  }),
);

/** What is on the device, which a test can change. */
function makeDownloaded(...ids: ReadonlyArray<string>) {
  const store = createStore(() => ({ ids: new Set(ids) }));
  return {
    downloadedIds: () => store.getState().ids,
    subscribe: store.subscribe,
    have: (...now: ReadonlyArray<string>) => store.setState({ ids: new Set(now) }),
  };
}

const tides = (sequence: string) => [{ title: "Tides", sequence }];

it.effect("with only what is Downloaded, every view of Books has those and what holds them", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    server.parts = [
      part({
        books: [
          book("1", { series: tides("3"), addedAt: 1 }),
          book("2", { series: tides("1"), addedAt: 2 }),
          book("3", { authors: ["Ben Ode"], series: tides("2"), addedAt: 3 }),
        ],
        collections: [
          { id: "both", title: "Both", bookIds: ["3", "2"] },
          { id: "away", title: "Away", bookIds: ["3"] },
        ],
      }),
    ];
    server.progress = [listenedTo("1"), listenedTo("3")];
    const library = yield* start(source, yield* makePretendStorage);
    yield* whole(library);
    yield* until(() => library.unfinished().length === 2);
    const downloaded = makeDownloaded("1", "2", "no longer there");
    const only = yield* library.onlyDownloaded(downloaded);
    expect(idsOf(only.books("name"))).toEqual(["1", "2"]);
    expect(idsOf(only.books("recently-added"))).toEqual(["2", "1"]);
    expect(titles(only.authors("name"))).toEqual(["Ana Núñez"]);
    expect(idsOf(only.oneSeries("tides")?.books ?? [])).toEqual(["2", "1"]);
    expect(titles(only.collections("name"))).toEqual(["Both"]);
    expect(idsOf(only.collection("both")?.books ?? [])).toEqual(["2"]);
    expect(only.unfinished().map((one) => one.book.id)).toEqual(["1"]);

    downloaded.have("3");
    expect(titles(only.authors("name"))).toEqual(["Ben Ode"]);
    expect(only.unfinished().map((one) => one.book.id)).toEqual(["3"]);
    downloaded.have();
    expect(only.books("name")).toEqual([]);
    expect(only.series("name")).toEqual([]);
  }),
);

it.effect("with only what is Downloaded, a Show has those Episodes, and one without any goes", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(100 * DAY);
    const { server, source } = makeServer();
    server.shows = [
      showsPart({
        shows: [
          show("a", [
            episode("a1", { publishedAt: 97 * DAY }),
            episode("a2", { publishedAt: 98 * DAY }),
            episode("a3", { publishedAt: 99 * DAY }),
          ]),
          show("b", [episode("b1", { publishedAt: 96 * DAY })]),
          show("c", [episode("c1", { publishedAt: 95 * DAY })]),
        ],
      }),
    ];
    server.progress = [
      listenedTo("a1", { kind: "episode" }),
      listenedTo("c1", { kind: "episode", finished: true }),
    ];
    const library = yield* start(source, yield* makePretendStorage);
    yield* showsWhole(library);
    yield* until(() => library.shows.unfinished().length > 0);
    const downloaded = makeDownloaded("a1", "a2", "b1");
    const only = yield* library.shows.onlyDownloaded(downloaded);
    expect(titles(only.shows("name"))).toEqual(["Show a", "Show b"]);
    expect(idsOf(only.episodesOf("a"))).toEqual(["a2", "a1"]);
    expect(idsOf(only.othersThan({ id: "a2", showId: "a" }))).toEqual(["a1"]);
    expect(idsOf(only.newEpisodes("published"))).toEqual(["a2", "b1"]);
    expect(idsOf(only.unfinished())).toEqual(["a1"]);

    // What plays changes every few seconds, and moves nothing of another Show.
    const ofB = only.episodesOf("b");
    const before = only.othersThan({ id: "a3", showId: "a" })[0]?.heard?.secondsLeft;
    const shows = only.shows("name");
    library.shows.followPlaces(
      new Map([
        [
          "a2",
          {
            item: { kind: "episode", id: "a2", showId: "a" },
            positionSeconds: 300,
            finished: false,
            leftAt: 100 * DAY,
          },
        ],
      ]),
    );
    expect(only.episodesOf("b")).toBe(ofB);
    // Also on the page of an Episode that isn't Downloaded.
    expect(only.othersThan({ id: "a3", showId: "a" })[0]?.heard?.secondsLeft).not.toBe(before);
    expect(only.shows("name")).toBe(shows);
    expect(idsOf(only.newEpisodes("published"))).toEqual(["b1"]);

    // The last one that was played isn't Downloaded.
    downloaded.have("a3", "b1", "c1");
    expect(titles(only.shows("recently-played"))).toEqual(
      titles(library.shows.shows("recently-played")),
    );

    downloaded.have("a3");
    expect(titles(only.shows("name"))).toEqual(["Show a"]);
    expect(idsOf(only.episodesOf("a"))).toEqual(["a3"]);
    expect(only.show("b")).toBeUndefined();
    expect(library.shows.show("b")).toBeDefined();
  }),
);
