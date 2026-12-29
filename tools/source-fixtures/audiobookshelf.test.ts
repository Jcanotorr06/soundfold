import { it } from "@effect/vitest";
import {
  checkBookProgress,
  checkBooksLibrary,
  checkShowsLibrary,
  checkSourceConnection,
  makeFetchNetwork,
  makePretendCovers,
  makePretendSecureStorage,
  makePretendStorage,
  NetworkFailure,
  type PlaybackFile,
  startBooksAndShows,
  startSourceConnection,
} from "@soundfold/core";
import { makeAudiobookshelf } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { expect } from "vite-plus/test";

const address = "http://127.0.0.1:14378";
const credentials = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("soundfold-test"),
} as const;

const network = makeFetchNetwork(
  (url, options) => {
    const controller = new AbortController();
    return {
      response: fetch(url, { ...options, signal: controller.signal }),
      cancel: () => controller.abort(),
    };
  },
  () => "unreachable",
);

const titles = (items: ReadonlyArray<{ readonly title: string }>) =>
  items.map(({ title }) => title);

const fixture = it.effect.skipIf(process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1");

fixture("Audiobookshelf satisfies the shared Source connection checks", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    const session = yield* checkSourceConnection({ source, signIn: [address, credentials] });
    expect(source.accountName(session)).toBe("fixture");
  }),
);

fixture("Audiobookshelf saves Book progress, completion and replay", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    yield* source.signIn(address, { ...credentials, username: "fixture-admin" }, () => Effect.void);
    const book = yield* checkBooksLibrary(source);
    yield* checkBookProgress(source, book);
  }),
);

fixture("Audiobookshelf shares a Book bookmark's position and title across sessions", () =>
  Effect.gen(function* () {
    const writer = yield* makeAudiobookshelf(network);
    const reader = yield* makeAudiobookshelf(network);
    const admin = { ...credentials, username: "fixture-admin" };
    yield* writer.signIn(address, admin, () => Effect.void);
    yield* reader.signIn(address, admin, () => Effect.void);
    const { id } = yield* checkBooksLibrary(writer);
    const bookmark = { positionSeconds: 35.25, title: "The turning point" };
    yield* writer.saveBookmark(id, bookmark);
    yield* Effect.ensuring(
      Effect.gen(function* () {
        expect((yield* reader.readAllBookmarks).items).toContainEqual({ bookId: id, ...bookmark });
        const renamed = { ...bookmark, title: "The crossing" };
        yield* reader.saveBookmark(id, renamed);
        expect(yield* writer.readBookmarks(id)).toContainEqual(renamed);
        yield* reader.removeBookmark(id, bookmark.positionSeconds);
        expect((yield* writer.readAllBookmarks).items).not.toContainEqual({
          bookId: id,
          ...renamed,
        });
      }),
      writer.removeBookmark(id, bookmark.positionSeconds).pipe(Effect.ignore),
    );
  }),
);

fixture("recovers a rotating Audiobookshelf session after a lost refresh response", () =>
  Effect.gen(function* () {
    // Reject the old access token through the real API without waiting for its expiry.
    let expiredAccess: string | undefined;
    let rotations = 0;
    let loseResponse = true;
    const withExpiry = {
      fetch: (request: Parameters<typeof network.fetch>[0]) =>
        Effect.gen(function* () {
          const path = new URL(Redacted.value(request.url)).pathname;
          if (path === "/auth/refresh") {
            rotations += 1;
            const reply = yield* network.fetch(request);
            if (loseResponse) {
              expect(reply.status).toBe(200);
              return yield* new NetworkFailure({ reason: "unreachable" });
            }
            return reply;
          }
          if (path !== "/api/authorize" || !request.headers) return yield* network.fetch(request);
          const headers = Redacted.value(request.headers);
          expiredAccess ??= headers.Authorization;
          return yield* network.fetch(
            headers.Authorization === expiredAccess
              ? { ...request, headers: Redacted.make({ Authorization: "Bearer expired" }) }
              : request,
          );
        }),
    };

    const device = yield* makePretendSecureStorage;
    const boot = Effect.gen(function* () {
      const source = yield* makeAudiobookshelf(withExpiry);
      const connection = yield* startSourceConnection(
        "books-and-shows",
        source,
        (url) => new URL(url),
        { device },
      );
      return { source, connection };
    });

    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source, connection } = yield* boot;
        yield* connection.signIn(address, credentials, address);
        expect((yield* Effect.flip(source.checkReachability)).reason).toBe("unreachable");
        expect(yield* source.signInState).toBe("signed-in");
      }),
    );
    const savedBefore = yield* device.read("books-and-shows");
    if (!savedBefore) return yield* Effect.die("The original session was not saved");
    expect(Redacted.value(savedBefore)).not.toContain("soundfold-test");

    loseResponse = false;
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source, connection } = yield* boot;
        expect(connection.state.getState().source).toEqual({ address, username: "fixture" });
        yield* Effect.all([source.checkReachability, source.checkReachability], {
          concurrency: "unbounded",
        });
      }),
    );
    const savedAfter = yield* device.read("books-and-shows");
    if (!savedAfter) return yield* Effect.die("The rotated session was not saved");
    expect(Redacted.value(savedAfter)).not.toBe(Redacted.value(savedBefore));
    expect(Redacted.value(savedAfter)).not.toContain("soundfold-test");
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source } = yield* boot;
        yield* source.checkReachability;
      }),
    );
    expect(rotations).toBe(2);
  }),
);

fixture("Audiobookshelf's Books satisfy the shared checks, and its libraries appear as one", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    const storage = yield* makePretendStorage;
    const connection = yield* startSourceConnection(
      "books-and-shows",
      source,
      (url) => new URL(url),
      { local: storage },
    );
    yield* connection.signIn(address, credentials, address);
    yield* checkBooksLibrary(source);

    const { books: library } = yield* startBooksAndShows(source, connection.state, {
      storage,
      openCovers: () => makePretendCovers,
    });
    const changed = yield* Queue.unbounded<void>();
    library.state.subscribe(() => Queue.offerUnsafe(changed, undefined));
    while (library.state.getState().status !== "whole" || library.unfinished().length === 0)
      yield* Queue.take(changed);

    // By the names that Audiobookshelf supplies, such as "Atlas 2, The". The ebook has no audio.
    expect(titles(library.books("name"))).toEqual([
      "The Atlas 2",
      "Brass Key",
      "Copper Bell",
      "First Light",
      "A Long Séjour",
      "Night Tide",
      "A Quiet Room",
    ]);
    // She has a record of her own in each of the server's libraries.
    expect(titles(library.authors("name"))).toEqual(["Ana Núñez", "Ben Ode"]);
    expect(library.authors("name")[0]?.books).toHaveLength(4);
    const [voyages] = library.series("name");
    expect(voyages).toMatchObject({ title: "The Voyages", sortTitle: "Voyages, The" });
    expect(titles(voyages?.books ?? [])).toEqual(["First Light", "Night Tide"]);
    const [collection] = library.collections("name");
    expect(titles(collection?.books ?? [])).toEqual(["Night Tide", "A Quiet Room"]);

    const bookOf = (title: string) => library.books("name").find((book) => book.title === title);
    const atlas = bookOf("The Atlas 2");
    const light = bookOf("First Light");
    expect(atlas).toMatchObject({ durationSeconds: 90, parts: [45, 45] });
    expect(atlas?.chapters).toEqual([
      { title: "Chapter 1", startSeconds: 0 },
      { title: "Chapter 2", startSeconds: 45 },
    ]);
    expect(light?.series).toEqual([{ title: "The Voyages", sequence: "2" }]);
    expect(light?.year).toBe("2011");
    expect(library.books("name").at(-1)?.narrators).toEqual(["Cleo Wren"]);
    expect(library.unfinished()).toMatchObject([
      { book: { title: "The Atlas 2" }, share: 60 / 90 },
    ]);

    const cover = yield* source.resolveCover(atlas?.coverId ?? "");
    const picture = yield* Effect.promise(() => fetch(Redacted.value(cover)));
    expect(picture.headers.get("content-type")).toContain("image/");
    yield* Effect.promise(() => picture.arrayBuffer());
  }).pipe(Effect.scoped),
);

fixture("Audiobookshelf's Shows satisfy the shared checks, and its libraries appear as one", () =>
  Effect.gen(function* () {
    // The date of one Episode is set anew each time that the server is prepared.
    yield* TestClock.setTime(Date.now());
    const source = yield* makeAudiobookshelf(network);
    const storage = yield* makePretendStorage;
    const connection = yield* startSourceConnection(
      "books-and-shows",
      source,
      (url) => new URL(url),
      { local: storage },
    );
    yield* connection.signIn(address, credentials, address);
    yield* checkShowsLibrary(source);

    const { shows } = yield* startBooksAndShows(source, connection.state, {
      storage,
      openCovers: () => makePretendCovers,
    });
    const changed = yield* Queue.unbounded<void>();
    shows.state.subscribe(() => Queue.offerUnsafe(changed, undefined));
    while (shows.state.getState().status !== "whole" || shows.unfinished().length === 0)
      yield* Queue.take(changed);

    const [tide, signal] = shows.shows("name");
    expect(tide).toMatchObject({ title: "Low Tide", author: "Ben Ode" });
    expect(signal).toMatchObject({ title: "The Signal 2", sortTitle: "Signal 2, The" });
    expect(shows.episodesOf(signal?.id ?? "")).toMatchObject([
      { title: "Épisode 10", durationSeconds: 20 },
      { title: "Épisode 2", publishedAt: Date.UTC(2019, 2, 12) },
    ]);
    expect(titles(shows.newEpisodes("published"))).toEqual(["Épisode 10"]);
    expect(shows.unfinished()).toMatchObject([
      { title: "Slack Water", show: { title: "Low Tide" }, heard: { share: 0.25 } },
    ]);

    const [latest] = shows.newEpisodes("published");
    if (!latest) return yield* Effect.die("There is no new Episode");
    expect(yield* shows.readNotes(latest)).toEqual([
      {
        kind: "paragraph",
        content: [
          { text: "Ana meets " },
          { text: "Ben Ode", bold: true },
          { text: ". See " },
          { text: "the tides", href: "https://example.com/tides" },
          { text: "." },
        ],
      },
      {
        kind: "list",
        ordered: false,
        items: ["High water", "Low water"].map((text) => [
          { kind: "paragraph", content: [{ text }] },
        ]),
      },
    ]);
  }).pipe(Effect.scoped),
);

const byTitle = <Item extends { readonly title: string }>(
  items: ReadonlyArray<Item>,
  title: string,
) => Effect.fromNullishOr(items.find((item) => item.title === title)).pipe(Effect.orDie);

/** Signs in and gives the first Book or Episode with a title. */
const openLibrary = Effect.gen(function* () {
  const source = yield* makeAudiobookshelf(network);
  yield* source.signIn(address, credentials, () => Effect.void);
  const books = yield* Stream.runCollect(source.readBooks(() => undefined));
  const shows = yield* Stream.runCollect(source.readShows(() => undefined));
  return {
    source,
    book: (title: string) =>
      Effect.map(
        byTitle(
          books.flatMap((part) => part.books),
          title,
        ),
        ({ id }) => ({ kind: "book", id }) as const,
      ),
    episode: (title: string) =>
      Effect.map(
        byTitle(
          shows.flatMap((part) => part.shows.flatMap(({ episodes }) => episodes)),
          title,
        ),
        ({ id, showId }) => ({ kind: "episode", id, showId }) as const,
      ),
  };
});

const mp3 = { contentType: "audio/mpeg", codec: "mp3" };
const aac = { contentType: "audio/mp4", codec: "aac" };
const alac = { contentType: "audio/mp4", codec: "alac" };
const hls = "application/vnd.apple.mpegurl";

/** Asks as an audio element does, which can't send a sign-in. */
const askForAudio = (file: PlaybackFile) =>
  Effect.promise(async () => {
    const reply = await fetch(Redacted.value(file.url), { headers: { Range: "bytes=0-9" } });
    await reply.arrayBuffer();
    return reply.status;
  });

fixture("plays the original files of Books and Episodes from addresses without a sign-in", () =>
  Effect.gen(function* () {
    const { source, book, episode } = yield* openLibrary;
    const atlas = yield* source.resolveSpoken(yield* book("The Atlas 2"), [mp3]);
    expect(atlas.files).toMatchObject([
      { durationSeconds: 45, ...mp3 },
      { durationSeconds: 45, ...mp3 },
    ]);
    const signal = yield* source.resolveSpoken(yield* episode("Épisode 10"), [mp3]);
    expect(signal.files).toMatchObject([{ durationSeconds: 20, ...mp3 }]);

    // Opening the next one must not end the one that is playing.
    for (const file of [...atlas.files, ...signal.files]) {
      expect(file.headers).toBeUndefined();
      expect(yield* askForAudio(file)).toBe(206);
    }
    const missing = source.resolveSpoken({ kind: "book", id: "missing" }, [mp3]);
    expect((yield* Effect.flip(missing)).reason).toBe("missing");
  }),
);

fixture("asks Audiobookshelf to convert only what the device can't play", () =>
  Effect.gen(function* () {
    const { source, book } = yield* openLibrary;
    const [key, bell] = [yield* book("Brass Key"), yield* book("Copper Bell")];
    // The server gives AAC and ALAC the same type.
    expect((yield* source.resolveSpoken(key, [mp3, aac])).files).toMatchObject([aac]);
    expect((yield* source.resolveSpoken(bell, [mp3, aac, alac])).files).toMatchObject([alac, alac]);
    const { files } = yield* source.resolveSpoken(bell, [mp3, aac]);
    expect(files).toMatchObject([{ contentType: hls, durationSeconds: 300 }]);
    expect(yield* askForAudio(files[0])).toBe(206);
    expect((yield* source.resolveSpoken(key, [mp3])).files).toMatchObject([{ contentType: hls }]);
  }),
);

fixture("reads Books with a session that has to be renewed first", () =>
  Effect.gen(function* () {
    let refreshes = 0;
    let expired: string | undefined;
    const source = yield* makeAudiobookshelf({
      fetch: (request) => {
        const headers = request.headers && Redacted.value(request.headers);
        if (Redacted.value(request.url).endsWith("/auth/refresh")) refreshes += 1;
        expired ??= headers?.["Authorization"];
        return network.fetch(
          expired !== undefined && headers?.["Authorization"] === expired
            ? { ...request, headers: Redacted.make({ Authorization: "Bearer expired" }) }
            : request,
        );
      },
    });
    yield* source.signIn(address, credentials, () => Effect.void);
    // Both find the session expired, and its refresh token works only once.
    const [progress] = yield* Effect.all(
      [source.readAllProgress, Stream.runDrain(source.readBooks(() => undefined))],
      { concurrency: "unbounded" },
    );
    expect(progress.items).not.toHaveLength(0);
    expect(refreshes).toBe(1);
  }),
);
