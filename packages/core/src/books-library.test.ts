import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";

import { chaptersOf } from "./book-views.ts";
import { startBooksLibrary } from "./books-library.ts";
import { makePretendCovers } from "./covers.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import type { SourceDetails, SourceStatus } from "./source-connection.ts";
import {
  type Book,
  type BooksLibraryPart,
  type Progress,
  SourceFailure,
  type SpokenItem,
} from "./sources.ts";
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
    progress: [] as ReadonlyArray<Progress & SpokenItem>,
    progressFailure: undefined as SourceFailure["reason"] | undefined,
    progressReads: 0,
  };
  const source = {
    readBooks: (known: (id: string) => Book | undefined) =>
      Stream.suspend(() => {
        server.reads += 1;
        server.known.push(["1", "2", "3"].filter((id) => known(id)));
        const { failure } = server;
        return Stream.concat(
          Stream.fromIterable(server.parts),
          failure ? Stream.fail(new SourceFailure({ reason: failure })) : Stream.empty,
        );
      }),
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
) {
  const connection = createStore<SourceStatus>(() => ({
    source: signedIn,
    storageUnavailable: false,
  }));
  return yield* startBooksLibrary(source, connection, {
    storage,
    openCovers: () => makePretendCovers,
  });
});
type Library = Effect.Success<ReturnType<typeof start>>;

/** Lets time pass until the library, or the server, is where the test needs it. */
const until = Effect.fnUntraced(function* (ready: () => boolean) {
  while (!ready()) yield* TestClock.adjust("1 second");
});
const whole = (library: Library) => until(() => library.state.getState().status === "whole");
const titles = (items: ReadonlyArray<{ readonly title: string }>) =>
  items.map(({ title }) => title);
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

it.effect("after an hour a changed Book changes in place, and one that is gone leaves", () =>
  Effect.gen(function* () {
    const { server, source } = makeServer();
    const storage = yield* makeStoredCopy(source);
    yield* TestClock.adjust("61 minutes");
    server.parts = [part({ unchanged: ["1"] }), part({ books: [book("3")] })];
    const library = yield* start(source, storage);
    yield* until(() => shown(library).includes("Book 3") && !shown(library).includes("Book 2"));
    expect(shown(library)).toEqual(["Book 1", "Book 3"]);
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
    }),
  );
}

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
