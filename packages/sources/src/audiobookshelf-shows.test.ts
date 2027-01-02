import { expect, it } from "@effect/vitest";
import { type Show, SourceFailure } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { readEpisodeNotes, readShows, readShowsForHome } from "./audiobookshelf-shows.ts";

// What the real server's fixtures don't hold. The rest is tested against that server, in
// tools/source-fixtures.

const episode = (id: string, more: object = {}) => ({
  id,
  title: `Episode ${id}`,
  publishedAt: 5,
  addedAt: 6,
  duration: 60,
  description: "<p>Long notes</p>",
  audioFile: { metadata: { filename: `${id}.mp3` }, mimeType: "audio/mpeg", codec: "mp3" },
  ...more,
});

/** A server with one Show in each of two libraries. */
function makeServer(episodes: ReadonlyArray<unknown>) {
  const server = { episodes, updatedAt: 1, asked: [] as Array<string> };
  const ask = (name: string, path: string, body?: object) =>
    Effect.sync((): unknown => {
      switch (name) {
        case "api.libraries":
          return {
            libraries: ["first", "second"].map((id) => ({ id, mediaType: "podcast", lastScan: 1 })),
          };
        case "api.libraries.items": {
          const isFirst = path.startsWith("/api/libraries/first/");
          return {
            results: [
              {
                id: isFirst ? "changing" : "still",
                updatedAt: isFirst ? server.updatedAt : 1,
                media: { numEpisodes: isFirst ? server.episodes.length : 0 },
              },
            ],
            total: 1,
          };
        }
        default: {
          const { libraryItemIds } = body as { libraryItemIds: ReadonlyArray<string> };
          server.asked.push(...libraryItemIds);
          return {
            libraryItems: libraryItemIds.map((id) => ({
              id,
              libraryId: id === "changing" ? "first" : "second",
              addedAt: 1,
              updatedAt: id === "changing" ? server.updatedAt : 1,
              media: {
                coverPath: null,
                metadata: { title: `Show ${id}`, titleIgnorePrefix: null, author: "Ana" },
                episodes: id === "changing" ? server.episodes : [],
              },
            })),
          };
        }
      }
    });
  const read = (known: ReadonlyArray<Show> = [], among?: ReadonlySet<string>) =>
    Effect.map(
      Stream.runCollect(readShows(ask)((id) => known.find((show) => show.id === id), among)),
      (parts) => ({
        shows: parts.flatMap((part) => part.shows),
        unchanged: parts.flatMap((part) => part.unchanged),
        shares: parts.map(({ share }) => share),
      }),
    );
  return { server, read };
}

it.effect("Shows of several libraries arrive as one, and only one that changed is read again", () =>
  Effect.gen(function* () {
    const { server, read } = makeServer([episode("1")]);
    const { shows, shares } = yield* read();
    expect(shows.map(({ title, author }) => [title, author])).toEqual([
      ["Show changing", "Ana"],
      ["Show still", "Ana"],
    ]);
    expect(shows[0]?.episodes).toEqual([
      {
        id: "1",
        title: "Episode 1",
        libraryId: "first",
        showId: "changing",
        addedAt: 6,
        publishedAt: 5,
        durationSeconds: 60,
        formats: [{ contentType: "audio/mpeg", codec: "mp3" }],
      },
    ]);
    expect(shares.at(-1)).toBe(1);

    server.asked = [];
    expect((yield* read(shows)).unchanged).toEqual(["changing", "still"]);
    expect(server.asked).toEqual([]);

    // A scan can save the Show's date before its new Episodes are there.
    server.episodes = [episode("1"), episode("2")];
    expect((yield* read(shows)).shows.map(({ episodes }) => episodes.length)).toEqual([2]);
    expect(server.asked).toEqual(["changing"]);

    server.asked = [];
    server.updatedAt = 2;
    yield* read(shows);
    expect(server.asked).toEqual(["changing"]);
  }),
);

it.effect("of some Shows, only those that changed are read", () =>
  Effect.gen(function* () {
    const { server, read } = makeServer([episode("1")]);
    expect((yield* read([], new Set(["still"]))).shows.map(({ id }) => id)).toEqual(["still"]);
    expect(server.asked).toEqual(["still"]);

    server.asked = [];
    const { shows } = yield* read([], new Set(["changing"]));
    expect(shows.map(({ id }) => id)).toEqual(["changing"]);
    yield* read(shows, new Set(["changing"]));
    expect(server.asked).toEqual(["changing"]);
  }),
);

it.effect("an Episode without a title or a date is there, and a malformed one is skipped", () =>
  Effect.gen(function* () {
    const { server, read } = makeServer([
      episode("1", {
        title: "",
        publishedAt: null,
        audioFile: { metadata: { filename: "02. Pilot.mp3" } },
      }),
      episode("2", { duration: "long" }),
      episode("3"),
    ]);
    const { shows } = yield* read();
    expect(shows[0]?.episodes.map(({ title, publishedAt }) => [title, publishedAt])).toEqual([
      ["02. Pilot", undefined],
      ["Episode 3", 5],
    ]);
    // It isn't asked for again and again.
    expect((yield* read(shows)).unchanged).toContain("changing");

    // One that was fine before stays as it was.
    server.updatedAt = 2;
    server.episodes = [episode("1"), episode("2"), episode("3", { duration: null })];
    const again = yield* read(shows);
    expect(again.shows[0]?.episodes.map(({ id }) => id)).toEqual(["1", "2", "3"]);

    // One without an ID could be any of them.
    server.updatedAt = 3;
    server.episodes = [episode("1"), episode("2"), { title: "Damaged" }];
    const last = yield* read(again.shows);
    expect(last.shows[0]?.episodes.map(({ id }) => id)).toEqual(["1", "2", "3"]);
  }),
);

it.effect("the share that has arrived grows with each Show", () =>
  Effect.gen(function* () {
    const results = ["1", "2", "3", "4"].map((id) => ({
      id,
      updatedAt: 1,
      media: { numEpisodes: 0 },
    }));
    const replies: Readonly<Record<string, unknown>> = {
      "api.libraries": { libraries: [{ id: "shows", mediaType: "podcast", lastScan: 1 }] },
      "api.libraries.items": { results, total: 4 },
      "api.items.batch.get": { libraryItems: [] },
    };
    const parts = yield* Stream.runCollect(
      readShows((name) => Effect.succeed(replies[name]))(() => undefined),
    );
    expect(parts.map(({ share }) => share)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  }),
);

it.effect("an Episode's notes are asked for by its Show, and there may be none", () =>
  Effect.gen(function* () {
    const asked: Array<string> = [];
    const notesOf = (description: unknown) =>
      readEpisodeNotes((_name, path) => {
        asked.push(path);
        return Effect.succeed({ id: "1", description });
      })({ id: "a/b", showId: "show" });
    expect(yield* notesOf("<p>Hello</p>")).toBe("<p>Hello</p>");
    expect(yield* notesOf(null)).toBeUndefined();
    expect(yield* notesOf(" \n")).toBeUndefined();
    expect(asked[0]).toBe("/api/podcasts/show/episode/a%2Fb");
    expect(
      yield* Effect.flip(
        readEpisodeNotes(() => Effect.fail(new SourceFailure({ reason: "missing" })))({
          id: "gone",
          showId: "show",
        }),
      ),
    ).toMatchObject({ reason: "missing" });
  }),
);

const recent = (libraryItemId: string) => ({ id: "e", libraryItemId, publishedAt: 5 });
const emptyShow = (id: string) => ({
  id,
  libraryId: "first",
  addedAt: 1,
  updatedAt: 1,
  media: {
    coverPath: null,
    metadata: { title: id, titleIgnorePrefix: null, author: null },
    episodes: [],
  },
});

it.effect("a Show or a library that can't be read leaves out only itself on a new device", () =>
  Effect.gen(function* () {
    const failure = new SourceFailure({ reason: "server-error" });
    const ask = (
      _name: string,
      path: string,
      body?: object,
    ): Effect.Effect<unknown, SourceFailure> => {
      if (path === "/api/me") return Effect.fail(failure);
      if (path === "/api/libraries")
        return Effect.succeed({
          libraries: ["first", "second"].map((id) => ({ id, mediaType: "podcast", lastScan: 1 })),
        });
      if (path.startsWith("/api/libraries/first/"))
        return Effect.succeed({ episodes: [recent("slow"), recent("broken"), recent("quick")] });
      if (path.startsWith("/api/libraries/second/")) return Effect.fail(failure);
      const [id = ""] = (body as { libraryItemIds: ReadonlyArray<string> }).libraryItemIds;
      if (id === "broken") return Effect.fail(failure);
      const reply = Effect.succeed({ libraryItems: [emptyShow(id)] });
      return id === "slow" ? Effect.delay(reply, "1 minute") : reply;
    };
    const arrived: Array<string> = [];
    yield* readShowsForHome(ask)(0, () => undefined).pipe(
      Stream.runForEach(({ shows }) =>
        Effect.sync(() => void arrived.push(...shows.map(({ id }) => id))),
      ),
      Effect.forkScoped,
    );
    yield* TestClock.adjust("10 seconds");
    expect(arrived).toEqual(["quick"]);
  }),
);
