import { expect, it } from "@effect/vitest";
import type { Book } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { readAllProgress, readBooks } from "./audiobookshelf-library.ts";

// Replies that the real server gives only when something is wrong or changes at the same time. The rest
// is tested against that server, in tools/source-fixtures.

const listed = (id: string, more: object = {}) => ({
  id,
  updatedAt: 1,
  media: { numTracks: 1, metadata: { authorName: "Ana", narratorName: "", seriesName: "" } },
  ...more,
});
const detailed = (id: string) => ({
  id,
  libraryId: "library",
  addedAt: 1,
  updatedAt: 1,
  media: {
    duration: 60,
    metadata: { title: `Book ${id}`, authors: [{ name: "Ana" }], narrators: [], series: [] },
    chapters: [],
    tracks: [{ duration: 60 }],
  },
});
const many = (count: number) => Array.from({ length: count }, (_, index) => listed(String(index)));

/** A server with one library of Books, whose replies a test can change. */
function makeServer(books: ReadonlyArray<unknown>) {
  const server = {
    books,
    lastScan: 1,
    details: detailed as (id: string) => object | undefined,
    /** Happens before each page of the list. */
    beforePage: (_page: number) => {},
    /** How many Books were asked for in full. */
    asked: 0,
  };
  const ask = (name: string, path: string, body?: object) =>
    Effect.sync((): unknown => {
      switch (name) {
        case "api.libraries":
          return {
            libraries: [
              { id: "library", mediaType: "book", lastScan: server.lastScan },
              { id: "shows", mediaType: "podcast", lastScan: 1 },
            ],
          };
        case "api.libraries.items": {
          const page = Number(/&page=(\d+)/u.exec(path)?.[1]);
          const limit = Number(/&limit=(\d+)/u.exec(path)?.[1]);
          server.beforePage(page);
          return {
            results: server.books.slice(page * limit, (page + 1) * limit),
            total: server.books.length,
          };
        }
        case "api.items.batch.get": {
          const { libraryItemIds } = body as { libraryItemIds: ReadonlyArray<string> };
          server.asked += libraryItemIds.length;
          return { libraryItems: libraryItemIds.flatMap((id) => server.details(id) ?? []) };
        }
        case "api.libraries.authors":
          return { authors: [] };
        default:
          return { results: [], total: 0 };
      }
    });
  const read = (known: ReadonlyArray<Book> = []) =>
    Effect.map(
      Stream.runCollect(readBooks(ask)((id) => known.find((book) => book.id === id))),
      (parts) => ({
        books: parts.flatMap((part) => part.books),
        unchanged: parts.flatMap((part) => part.unchanged),
        unreadable: parts.flatMap((part) => part.unreadable),
        shares: parts.map(({ share }) => share),
      }),
    );
  return { server, read };
}

it.effect("a long list arrives whole, and only what changed is asked for again", () =>
  Effect.gen(function* () {
    const { server, read } = makeServer(many(1201));
    const first = yield* read();
    expect(first.books).toHaveLength(1201);
    expect(first.shares.at(-1)).toBe(1);
    expect(first.shares).toEqual([...first.shares].sort((one, other) => one - other));

    server.asked = 0;
    server.books = [
      ...many(1199),
      // Renaming an author or a narrator doesn't change the date of their Books.
      ...[
        { authorName: "Ana Núñez", narratorName: "" },
        { authorName: "Ana", narratorName: "Cleo Wren" },
      ].map((names, index) =>
        listed(String(1199 + index), {
          media: { numTracks: 1, metadata: { ...names, seriesName: "" } },
        }),
      ),
    ];
    const second = yield* read(first.books);
    expect(second.unchanged).toHaveLength(1199);
    expect(server.asked).toBe(2);
  }),
);

it.effect("one malformed Book is skipped by its ID, and the others arrive", () =>
  Effect.gen(function* () {
    const { server, read } = makeServer([listed("1"), { id: "2" }, listed("3"), listed("4")]);
    // The fourth is gone by the time that its details are asked for.
    server.details = (id) =>
      id === "4" ? undefined : id === "3" ? { ...detailed(id), media: {} } : detailed(id);
    const { books, unreadable } = yield* read();
    expect(books.map(({ id }) => id)).toEqual(["1"]);
    expect(new Set(unreadable)).toEqual(new Set(["2", "3", "4"]));
  }),
);

for (const [name, change] of [
  [
    "a Book that leaves the list",
    (server: ReturnType<typeof makeServer>["server"]) => (page: number) => {
      // The rest moves up, and the one that was at the start of the next page would be missed.
      if (page === 1) server.books = server.books.slice(1);
    },
  ],
  [
    "one that leaves while another arrives",
    (server: ReturnType<typeof makeServer>["server"]) => (page: number) => {
      if (page === 1) server.books = [listed("new"), ...server.books.slice(0, -1)];
    },
  ],
  [
    "a scan that ends",
    (server: ReturnType<typeof makeServer>["server"]) => () => {
      server.lastScan = 2;
    },
  ],
] as const) {
  it.effect(`${name} while it is read makes the reading fail, so that nothing is removed`, () =>
    Effect.gen(function* () {
      const { server, read } = makeServer(many(700));
      server.beforePage = change(server);
      expect((yield* Effect.flip(read())).reason).toBe("invalid-reply");
    }),
  );
}

it.effect("progress says which Book or Episode it is of, and leaves out what is of neither", () =>
  Effect.gen(function* () {
    const progress = {
      libraryItemId: "item",
      episodeId: null,
      currentTime: 12.5,
      isFinished: false,
      hideFromContinueListening: true,
      lastUpdate: 9,
    };
    const { items, unreadable } = yield* readAllProgress(() =>
      Effect.succeed({
        mediaProgress: [
          progress,
          { ...progress, episodeId: "episode" },
          { ...progress, libraryItemId: null },
          { id: "progress-id", libraryItemId: "damaged" },
          { id: "progress-id" },
        ],
      }),
    );
    const read = { positionSeconds: 12.5, updatedAt: 9, finished: false, dismissed: true };
    expect(items).toEqual([
      { kind: "book", id: "item", ...read },
      { kind: "episode", id: "episode", ...read },
    ]);
    expect(unreadable).toEqual([{ kind: "book", id: "damaged" }, undefined]);
  }),
);
