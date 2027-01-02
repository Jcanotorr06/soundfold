import { it } from "@effect/vitest";
import {
  type Book,
  BooksAndShowsSource,
  checkBookBookmarks,
  checkBooksLibrary,
  checkLibraryChanges,
  checkShowsLibrary,
  checkSourceConnection,
  checkSpokenProgress,
  makeFetchNetwork,
  makePretendCovers,
  makePretendPlayer,
  makePretendSecureStorage,
  makePretendStorage,
  NetworkFailure,
  placeToRecover,
  type PlaybackFile,
  Player,
  type SourceStatus,
  type StorageService,
  SpokenOnDevice,
  startBooksAndShows,
  startCore,
  startSourceConnection,
  type UpNextEpisode,
} from "@soundfold/core";
import { makeAudiobookshelf } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { expect, vi } from "vite-plus/test";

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
  (url) => new WebSocket(url),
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

fixture("Audiobookshelf saves progress, completion and replay of Books and Episodes", () =>
  Effect.gen(function* () {
    // The server's clock is compared with this one.
    yield* TestClock.setTime(Date.now());
    const source = yield* makeAudiobookshelf(network);
    yield* source.signIn(address, { ...credentials, username: "fixture-admin" }, () => Effect.void);
    const book = yield* checkBooksLibrary(source);
    yield* checkSpokenProgress(source, { kind: "book", id: book.id }, book.durationSeconds);
    const { id, showId, durationSeconds } = yield* checkShowsLibrary(source);
    yield* checkSpokenProgress(source, { kind: "episode", id, showId }, durationSeconds);
  }),
);

const byId = (one: { readonly id: string }, other: { readonly id: string }) =>
  one.id < other.id ? -1 : 1;

fixture("what a new device gets first is the same as in the whole libraries", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    yield* source.signIn(address, credentials, () => Effect.void);
    const [allBooks, allShows, booksForHome, begunShows, newShows, { items: progress }] =
      yield* Effect.all([
        Stream.runCollect(source.readBooks(() => undefined)),
        Stream.runCollect(source.readShows(() => undefined)),
        Stream.runCollect(source.readBooksForHome),
        Stream.runCollect(source.readShowsForHome(Number.MAX_SAFE_INTEGER, () => undefined)),
        Stream.runCollect(source.readShowsForHome(0, () => undefined)),
        source.readAllProgress,
      ]);
    const books = allBooks.flatMap((part) => part.books);
    const shows = allShows.flatMap((part) => part.shows);
    // There are fewer than 20, so all of them are among the newest.
    expect(booksForHome.flatMap((part) => part.books).toSorted(byId)).toEqual(books.toSorted(byId));

    const begun = progress.filter(
      ({ kind, positionSeconds, finished, dismissed }) =>
        kind === "episode" && positionSeconds > 0 && !finished && !dismissed,
    );
    expect(begun.length).toBeGreaterThan(0);
    expect(begunShows.flatMap((part) => part.shows).toSorted(byId)).toEqual(
      shows
        .filter(({ episodes }) => episodes.some(({ id }) => begun.some((one) => one.id === id)))
        .toSorted(byId),
    );
    expect(newShows.flatMap((part) => part.shows).toSorted(byId)).toEqual(
      shows
        .filter(({ episodes }) => episodes.some(({ publishedAt }) => publishedAt !== undefined))
        .toSorted(byId),
    );
  }),
);

const sendToServer = (path: string, method: string, headers: object, body?: object) =>
  Effect.promise(() =>
    fetch(address + path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body && { body: JSON.stringify(body) }),
    }).then((reply) => {
      expect(reply.ok).toBe(true);
      return reply.json().catch(() => undefined);
    }),
  );

/** Asks as an administrator would in the server's own app. */
const adminRequest = Effect.fnUntraced(function* (path: string, method: string, body?: object) {
  const { user } = yield* sendToServer(
    "/login",
    "POST",
    { "x-return-tokens": "true" },
    { username: "fixture-admin", password: "soundfold-test" },
  ).pipe(
    Effect.flatMap(
      Schema.decodeUnknownEffect(
        Schema.Struct({ user: Schema.Struct({ accessToken: Schema.String }) }),
      ),
    ),
  );
  return yield* sendToServer(path, method, { authorization: `Bearer ${user.accessToken}` }, body);
});

fixture("Audiobookshelf says so when something in its libraries changes", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    // The server tells only the account that changed a collection.
    yield* source.signIn(address, { ...credentials, username: "fixture-admin" }, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readBooks(() => undefined));
    const book = parts.flatMap(({ books }) => books)[0];
    if (!book) return yield* Effect.die("The fixtures need a Book");
    const { id: collectionId } = yield* adminRequest("/api/collections", "POST", {
      libraryId: book.libraryId,
      name: "Made during a test",
      books: [book.id],
    }).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String }))));
    yield* checkLibraryChanges(
      source,
      Effect.asVoid(adminRequest(`/api/collections/${collectionId}`, "DELETE")),
    );
  }).pipe(Effect.scoped),
);

fixture("Audiobookshelf shares a Book bookmark's position and title across sessions", () =>
  Effect.gen(function* () {
    const writer = yield* makeAudiobookshelf(network);
    const reader = yield* makeAudiobookshelf(network);
    const admin = { ...credentials, username: "fixture-admin" };
    yield* writer.signIn(address, admin, () => Effect.void);
    yield* reader.signIn(address, admin, () => Effect.void);
    const { id } = yield* checkBooksLibrary(writer);
    yield* checkBookBookmarks(writer, id, reader);
  }),
);

fixture(
  "Audiobookshelf keeps one copy of an Episode and deletes the emptied Up Next playlist",
  () =>
    Effect.gen(function* () {
      const source = yield* makeAudiobookshelf(network);
      yield* source.signIn(address, credentials, () => Effect.void);
      const episode = yield* checkShowsLibrary(source);
      const { id, showId, libraryId } = episode;
      if (!libraryId) return yield* Effect.die("The fixture Episode needs a podcast library");
      const add = source.changeUpNext({
        kind: "add",
        episode: { id, showId, libraryId },
        at: "last",
      });
      const remove = source.changeUpNext({ kind: "remove", episodeId: id });
      yield* Effect.gen(function* () {
        yield* add;
        yield* add;
        expect(yield* source.readUpNext).toEqual([{ id, showId, libraryId }]);
        yield* remove;
        expect(yield* source.readUpNext).toEqual([]);
        yield* add;
        expect(yield* source.readUpNext).toEqual([{ id, showId, libraryId }]);
      }).pipe(Effect.ensuring(Effect.ignore(remove)));
    }),
);

fixture(
  "merges only marked playlists and applies an edit to the latest list across libraries",
  () =>
    Effect.gen(function* () {
      let whileMerging: Effect.Effect<void> | undefined;
      let unreadablePlaylist: string | undefined;
      let throttledPlaylist: string | undefined;
      const source = yield* makeAudiobookshelf({
        fetch: (request) =>
          Effect.gen(function* () {
            const path = new URL(Redacted.value(request.url)).pathname;
            if (throttledPlaylist && path.startsWith(`/api/playlists/${throttledPlaylist}/item/`)) {
              throttledPlaylist = undefined;
              return { status: 429, body: undefined };
            }
            if (path.endsWith("/batch/remove") && whileMerging) {
              const addition = whileMerging;
              whileMerging = undefined;
              yield* addition;
            }
            const reply = yield* network.fetch(request);
            const { body } = reply;
            if (
              path !== "/api/playlists" ||
              !unreadablePlaylist ||
              !body ||
              typeof body !== "object" ||
              !("playlists" in body) ||
              !Array.isArray(body.playlists)
            )
              return reply;
            const playlists: ReadonlyArray<unknown> = body.playlists;
            return {
              ...reply,
              body: {
                playlists: playlists.map((raw) => {
                  if (
                    !raw ||
                    typeof raw !== "object" ||
                    !("id" in raw) ||
                    raw.id !== unreadablePlaylist ||
                    !("items" in raw) ||
                    !Array.isArray(raw.items)
                  )
                    return raw;
                  const items: ReadonlyArray<unknown> = raw.items;
                  return Object.assign(raw, { items: [...items, {}] });
                }),
              },
            };
          }),
      });
      yield* source.signIn(address, credentials, () => Effect.void);
      const parts = yield* Stream.runCollect(source.readShows(() => undefined));
      const episodes = parts.flatMap(({ shows }) => shows.flatMap((show) => show.episodes));
      const first = episodes.find((episode) => episode.libraryId !== undefined);
      const second = episodes.find(
        (episode) => episode.libraryId === first?.libraryId && episode.id !== first?.id,
      );
      const other = episodes.find(
        (episode) => episode.libraryId !== undefined && episode.libraryId !== first?.libraryId,
      );
      if (!first?.libraryId || !second?.libraryId || !other?.libraryId)
        return yield* Effect.die("The fixtures need Episodes in two different libraries");
      const a = { id: first.id, showId: first.showId, libraryId: first.libraryId };
      const b = { id: second.id, showId: second.showId, libraryId: second.libraryId };
      const c = { id: other.id, showId: other.showId, libraryId: other.libraryId };

      const login = yield* Effect.promise(() =>
        fetch(address + "/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-return-tokens": "true" },
          body: JSON.stringify({ username: "fixture", password: "soundfold-test" }),
        }).then((reply) => reply.json()),
      );
      const { user } = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ user: Schema.Struct({ accessToken: Schema.String }) }),
      )(login);
      const external = (path: string, options?: RequestInit) =>
        Effect.promise(() =>
          fetch(address + "/api/playlists" + path, {
            ...options,
            headers: {
              authorization: `Bearer ${user.accessToken}`,
              "content-type": "application/json",
            },
          }),
        );
      const playlistIds = new Set<string>();
      const create = Effect.fnUntraced(function* (
        description: string,
        items: ReadonlyArray<UpNextEpisode>,
      ) {
        const reply = yield* external("", {
          method: "POST",
          body: JSON.stringify({
            name: "Up Next",
            description,
            libraryId: items[0]?.libraryId,
            items: items.map(({ id, showId }) => ({ episodeId: id, libraryItemId: showId })),
          }),
        });
        expect(reply.ok).toBe(true);
        const { id } = yield* Effect.promise(() => reply.json()).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String }))),
        );
        playlistIds.add(id);
        return id;
      });

      yield* Effect.gen(function* () {
        const personal = yield* create("Made by the listener", [b]);
        const primary = yield* create("Managed by Soundfold", [a]);
        const duplicate = yield* create("Managed by Soundfold", [a]);
        whileMerging = external(`/${duplicate}/batch/add`, {
          method: "POST",
          body: JSON.stringify({ items: [{ episodeId: b.id, libraryItemId: b.showId }] }),
        }).pipe(
          Effect.tap((response) => Effect.sync(() => expect(response.ok).toBe(true))),
          Effect.asVoid,
        );
        expect((yield* Effect.flip(source.readUpNext)).reason).toBe("invalid-reply");
        expect(yield* source.readUpNext).toEqual([a, b]);
        expect((yield* external(`/${duplicate}`)).status).toBe(404);
        const personalReply = yield* external(`/${personal}`);
        expect(yield* Effect.promise(() => personalReply.json())).toMatchObject({
          description: "Made by the listener",
          items: [{ episodeId: b.id }],
        });

        const previous = yield* source.readUpNext;
        const otherLibrary = yield* create("Managed by Soundfold", [c]);
        unreadablePlaylist = primary;
        expect(yield* source.readUpNext).toEqual([a, b, c]);
        throttledPlaylist = otherLibrary;
        const remove = source.changeUpNext({ kind: "remove", episodeId: c.id });
        expect((yield* Effect.flip(remove)).reason).toBe("server-error");
        expect(yield* remove).toEqual([a, b]);
        unreadablePlaylist = undefined;
        const restoredLibrary = yield* create("Managed by Soundfold", [c]);
        expect(
          yield* source.changeUpNext(
            { kind: "move", episodeId: b.id, nearId: a.id, side: "before" },
            previous,
          ),
        ).toEqual([b, a, c]);
        expect(yield* source.readUpNext).toEqual([b, a, c]);
        expect(
          yield* source.changeUpNext(
            { kind: "move", episodeId: c.id, nearId: a.id, side: "before" },
            [b, a, c],
          ),
        ).toEqual([b, c, a]);

        yield* external(`/${primary}`, { method: "DELETE" });
        expect(
          yield* source.changeUpNext(
            { kind: "move", episodeId: a.id, nearId: c.id, side: "before" },
            [b, c, a],
          ),
        ).toEqual([c]);
        expect(yield* source.changeUpNext({ kind: "remove", episodeId: c.id })).toEqual([]);
        expect((yield* external(`/${restoredLibrary}`)).status).toBe(404);
        expect(yield* source.readUpNext).toEqual([]);
      }).pipe(
        Effect.ensuring(
          Effect.forEach(playlistIds, (id) => external(`/${id}`, { method: "DELETE" }), {
            discard: true,
          }),
        ),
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

/** Asks as the Downloader does, for the rest of a file. */
const askForRest = ({ url, headers, bytes }: PlaybackFile, from: number) =>
  Effect.promise(async () => {
    const reply = await fetch(Redacted.value(url), {
      headers: { ...(headers && Redacted.value(headers)), Range: `bytes=${from}-` },
    });
    const { byteLength } = await reply.arrayBuffer();
    const size = Number(/\/(\d+)$/u.exec(reply.headers.get("content-range") ?? "")?.[1]);
    return {
      status: reply.status,
      isWhole: byteLength === size - from,
      isAsLargeAsSaid: size === bytes,
      hasVersion: reply.headers.has("last-modified"),
    };
  });

const Sessions = Schema.Struct({ total: Schema.Int });
const countSessions = adminRequest("/api/sessions?itemsPerPage=1", "GET").pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(Sessions)),
  Effect.map(({ total }) => total),
);

fixture("hands over the files of Books and Episodes without disturbing what plays", () =>
  Effect.gen(function* () {
    const { source, book, episode } = yield* openLibrary;
    const [atlas, signal] = [yield* book("The Atlas 2"), yield* episode("Épisode 10")];
    // Both of the names that the server knows this device by are in use.
    const playing = [
      ...(yield* source.resolveSpoken(atlas, [mp3])).files,
      ...(yield* source.resolveSpoken(signal, [mp3])).files,
    ];
    const progress = yield* source.readAllProgress;
    const sessions = yield* countSessions;

    const files = [];
    for (const item of [atlas, signal, yield* book("Brass Key"), yield* episode("Slack Water")])
      files.push(...(yield* source.resolveOriginals(item)).files);
    expect(files).toMatchObject([
      { durationSeconds: 45, ...mp3 },
      { durationSeconds: 45, ...mp3 },
      { durationSeconds: 20, ...mp3 },
      { durationSeconds: 60, ...aac },
      { durationSeconds: 20, ...mp3 },
    ]);
    for (const file of files)
      expect(yield* askForRest(file, 1000)).toEqual({
        status: 206,
        isWhole: true,
        isAsLargeAsSaid: true,
        hasVersion: true,
      });

    for (const file of playing) expect(yield* askForAudio(file)).toBe(206);
    expect(yield* source.readAllProgress).toEqual(progress);
    expect(yield* countSessions).toBe(sessions);
    for (const missing of [
      { kind: "book", id: "missing" },
      { ...signal, id: "missing" },
    ] as const)
      expect((yield* Effect.flip(source.resolveOriginals(missing))).reason).toBe("missing");
  }),
);

fixture("says what kinds of audio a Book and an Episode are", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    yield* source.signIn(address, credentials, () => Effect.void);
    const books = (yield* Stream.runCollect(source.readBooks(() => undefined))).flatMap(
      (part) => part.books,
    );
    const formatsOf = (title: string) => books.find((one) => one.title === title)?.formats;
    expect(formatsOf("The Atlas 2")).toEqual([mp3]);
    expect(formatsOf("Copper Bell")).toEqual([alac]);
    const shows = (yield* Stream.runCollect(source.readShows(() => undefined))).flatMap(
      (part) => part.shows,
    );
    for (const { formats } of shows.flatMap(({ episodes }) => episodes))
      expect(formats).toEqual([mp3]);

    // A copy from before this was read is read again, and then no more.
    const older = new Map(
      books.map((book) => {
        const copy = { ...book };
        delete copy.formats;
        return [book.id, copy];
      }),
    );
    const again = yield* Stream.runCollect(source.readBooks((id) => older.get(id)));
    expect(again.flatMap((part) => part.books)).toHaveLength(books.length);
    const known = new Map(books.map((book) => [book.id, book]));
    const unchanged = yield* Stream.runCollect(source.readBooks((id) => known.get(id)));
    expect(unchanged.flatMap((part) => part.books)).toEqual([]);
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

// Those above write to the first Book.
const notBegun = "A Long Séjour";
const HOUR = 3_600_000;
const admin = { ...credentials, username: "fixture-admin" };

const Login = Schema.Struct({ user: Schema.Struct({ accessToken: Schema.String }) });
const Saved = Schema.Struct({ currentTime: Schema.Finite, lastUpdate: Schema.Finite });
const AllSaved = Schema.Struct({
  mediaProgress: Schema.Array(Schema.Struct({ id: Schema.String })),
});

/**
 * Another app of the same listener, which can hand in what was heard while it had no
 * connection. The server runs outside UTC, where it misreads the time of that. compose.yaml sets it.
 */
const openOtherApp = Effect.gen(function* () {
  const login = yield* Effect.promise(() =>
    fetch(`${address}/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-return-tokens": "true" },
      body: JSON.stringify({ username: admin.username, password: "soundfold-test" }),
    }).then((reply) => reply.json()),
  );
  const { user } = yield* Schema.decodeUnknownEffect(Login)(login);
  const ask = (path: string, options?: RequestInit) =>
    fetch(address + path, {
      ...options,
      headers: {
        authorization: `Bearer ${user.accessToken}`,
        "content-type": "application/json",
      },
    });
  return {
    read: async (book: Book) => {
      const reply = await ask(`/api/me/progress/${book.id}`);
      return reply.ok ? Schema.decodeUnknownSync(Saved)(await reply.json()) : undefined;
    },
    /** Another Book dated correctly would be the one that was played last. */
    forgetAll: async () => {
      const { mediaProgress } = Schema.decodeUnknownSync(AllSaved)(
        await ask("/api/me").then((reply) => reply.json()),
      );
      for (const { id } of mediaProgress)
        // oxlint-disable-next-line eslint/no-await-in-loop -- The server changes one account at a time.
        expect((await ask(`/api/me/progress/${id}`, { method: "DELETE" })).ok).toBe(true);
    },
    handIn: (book: Book, positionSeconds: number, heardAt: number) =>
      ask("/api/session/local-all", {
        method: "POST",
        body: JSON.stringify({
          deviceInfo: { deviceId: "other-app" },
          sessions: [
            {
              id: crypto.randomUUID(),
              libraryItemId: book.id,
              episodeId: null,
              mediaType: "book",
              displayTitle: book.title,
              displayAuthor: "",
              duration: book.durationSeconds,
              playMethod: 3,
              mediaPlayer: "Another app",
              deviceInfo: { deviceId: "other-app", clientName: "Another app" },
              date: new Date(heardAt).toISOString().slice(0, 10),
              dayOfWeek: "Monday",
              timeListening: 5,
              startTime: 0,
              currentTime: positionSeconds,
              startedAt: heardAt - 5000,
              updatedAt: heardAt,
            },
          ],
        }),
      }).then((reply) => expect(reply.ok).toBe(true)),
  };
});

/** A store that never changes. */
const still = <A>(value: A) => ({ getState: () => value, subscribe: () => () => undefined });

/** Soundfold on a device whose connection can go, with a Book that nobody has begun. */
const openDevice = Effect.fnUntraced(function* (
  /** That of an earlier run, which was killed. The app then opens without a connection. */
  kept?: StorageService,
) {
  if (!kept) yield* TestClock.setTime(Date.now());
  /** How many more requests get through. */
  let left = Infinity;
  const written: Array<unknown> = [];
  const source = yield* makeAudiobookshelf({
    fetch: (request) =>
      Effect.suspend(() => {
        if (left-- <= 0) return Effect.fail(new NetworkFailure({ reason: "unreachable" }));
        if (request.method === "PATCH") written.push(request.body);
        return network.fetch(request);
      }),
  });
  yield* source.signIn(address, admin, () => Effect.void);
  const parts = yield* Stream.runCollect(source.readBooks(() => undefined));
  const book = parts.flatMap(({ books }) => books).find((one) => one.title === notBegun);
  if (!book) return yield* Effect.die(`The fixtures need ${notBegun}`);

  const other = yield* openOtherApp;
  if (kept) left = 0;
  else {
    yield* Effect.promise(other.forgetAll);
    yield* Effect.addFinalizer(() => Effect.promise(other.forgetAll));
  }
  const storage = kept ?? (yield* makePretendStorage);

  const device = yield* makePretendPlayer;
  const status: SourceStatus = {
    source: { address, username: admin.username },
    storageUnavailable: false,
  };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, device.player),
    Effect.provideService(BooksAndShowsSource, source),
    Effect.provideService(SpokenOnDevice, {
      connection: still(status),
      storage,
      downloads: {
        find: () =>
          Effect.succeed(
            kept && [
              { url: Redacted.make("device://first") },
              ...(book.parts ?? [0])
                .slice(1)
                .map((_, index) => ({ url: Redacted.make(`device://${index}`) })),
            ],
          ),
      },
      settings: still({
        bookSpeed: 1,
        bookBackSeconds: 15,
        bookForwardSeconds: 30,
        showSpeed: 1,
        showBackSeconds: 15,
        showForwardSeconds: 30,
        goBackOnResume: true,
      }),
      notices: { show: () => Effect.void, clear: () => Effect.void },
      library: {
        books: {
          state: still(undefined),
          covers: { shown: () => undefined, load: () => Effect.succeed("") },
          book: (id) => (id === book.id ? book : undefined),
          nextInSeries: () => undefined,
          progress: () => undefined,
        },
        shows: {
          state: still(undefined),
          episode: () => undefined,
          nextInShow: () => undefined,
          progress: () => undefined,
          followPlaces: () => undefined,
          finished: Stream.empty,
        },
      },
    }),
  );
  const { player, booksAndShows } = core.commands;
  return {
    book,
    other,
    written,
    storage,
    player,
    editUpNext: core.commands.upNext,
    upNext: () => core.upNext?.state.getState()?.map(({ id }) => id),
    position: () => core.state.getState().player.positionSeconds,
    offer: () => placeToRecover(core.state.getState(), { kind: "book", id: book.id }),
    hear: (seconds: number) =>
      Effect.forEach(
        Array.from({ length: seconds }),
        () => Effect.andThen(TestClock.adjust("1 second"), device.advance(1)),
        { discard: true },
      ),
    cut: Effect.sync(() => {
      left = 0;
    }),
    /** It can be lost again after some requests. */
    reconnect: (requests = Infinity) =>
      Effect.suspend(() => {
        left = requests;
        return Effect.all(
          [core.upNext?.refresh ?? Effect.void, booksAndShows.retryProgress, core.lookElsewhere],
          { discard: true },
        );
      }),
    hasConnection: () => left > 0,
  };
});

/** The server answers in its own time, which the test's clock doesn't follow. */
const eventually = (check: () => void | Promise<void>) =>
  Effect.promise(() => vi.waitFor(check, { timeout: 4000 }));

fixture("the first listening without a connection reaches Audiobookshelf as one position", () =>
  Effect.gen(function* () {
    const { book, other, written, player, hear, cut, reconnect, offer } = yield* openDevice();
    yield* player.playBook(book.id);
    yield* cut;
    yield* hear(100);
    yield* player.pause;
    yield* TestClock.adjust("2 hours");
    expect(written).toEqual([]);

    yield* reconnect();
    yield* eventually(async () => expect((await other.read(book))?.currentTime).toBe(100));
    expect(written).toHaveLength(1);
    expect(offer()).toBeUndefined();
  }),
);

fixture("a Place that Audiobookshelf dates hours too early is neither missed nor overwritten", () =>
  Effect.gen(function* () {
    const { book, other, written, player, position, hear, cut, reconnect, offer } =
      yield* openDevice();
    yield* player.playBook(book.id);
    yield* hear(40);
    yield* player.pause;
    yield* eventually(async () => expect((await other.read(book))?.currentTime).toBe(40));

    // Nothing waits here, so what another app handed in is newer, although its time says otherwise.
    const heardAt = Date.now();
    yield* Effect.promise(() => other.handIn(book, 300, heardAt));
    const handedIn = yield* Effect.promise(() => other.read(book));
    expect(handedIn?.currentTime).toBe(300);
    expect(handedIn?.lastUpdate).toBeLessThan(heardAt - HOUR);
    yield* TestClock.adjust("2 minutes");
    yield* reconnect();
    yield* eventually(() => expect(position()).toBe(300));
    expect(offer()).toBeUndefined();

    // Both are used while this one has no connection, so nothing says which was last.
    yield* player.play;
    yield* cut;
    yield* hear(100);
    yield* player.pause;
    const here = position();
    yield* Effect.promise(() => other.handIn(book, 500, Date.now()));
    const before = written.length;
    yield* TestClock.adjust("2 minutes");
    yield* reconnect();
    yield* eventually(() =>
      expect(offer()).toMatchObject({
        device: { positionSeconds: here },
        server: { positionSeconds: 500 },
      }),
    );
    expect(written).toHaveLength(before);
    expect((yield* Effect.promise(() => other.read(book)))?.currentTime).toBe(500);

    yield* player.resumeFromDevice({ kind: "book", id: book.id });
    yield* hear(20);
    yield* player.pause;
    const resumed = position();
    yield* eventually(async () => expect((await other.read(book))?.currentTime).toBe(resumed));
    expect(offer()).toBeUndefined();
  }),
);

fixture("an app that opened without a connection doesn't overwrite another app's Place", () =>
  Effect.gen(function* () {
    const first = yield* openDevice();
    const { book, other } = first;
    yield* first.player.playBook(book.id);
    yield* first.hear(40);
    yield* first.player.pause;
    yield* eventually(async () => expect((await other.read(book))?.currentTime).toBe(40));
    yield* first.cut;
    yield* Effect.promise(() => other.handIn(book, 300, Date.now()));

    yield* TestClock.adjust("2 hours");
    const { player, position, hear, reconnect, offer, written } = yield* openDevice(first.storage);
    yield* player.playBook(book.id);
    yield* hear(6);
    // Just after Play, which says nothing about what was heard elsewhere before.
    yield* reconnect();
    yield* hear(10);
    yield* player.pause;
    yield* eventually(() =>
      expect(offer()).toMatchObject({
        device: { positionSeconds: position() },
        server: { positionSeconds: 300 },
      }),
    );
    expect(written).toEqual([]);
    expect((yield* Effect.promise(() => other.read(book)))?.currentTime).toBe(300);
  }),
);

for (const requests of [0, 1, 2, 3, 4, 5])
  fixture(
    `Up Next changes from offline join another device's, with the connection lost again after ${requests} requests`,
    () =>
      Effect.gen(function* () {
        const run = Effect.runPromiseWith(yield* Effect.context());
        const elsewhere = yield* makeAudiobookshelf(network);
        yield* elsewhere.signIn(address, admin, () => Effect.void);
        const parts = yield* Stream.runCollect(elsewhere.readShows(() => undefined));
        const episodes = parts
          .flatMap(({ shows }) => shows.flatMap((show) => show.episodes))
          .flatMap(({ id, showId, libraryId }) => (libraryId ? [{ id, showId, libraryId }] : []));
        const a = episodes.find((one) =>
          episodes.some((two) => two.id !== one.id && two.libraryId === one.libraryId),
        );
        const b = episodes.find(({ id, libraryId }) => id !== a?.id && libraryId === a?.libraryId);
        const c = episodes.find(({ libraryId }) => libraryId !== a?.libraryId);
        if (!a || !b || !c)
          return yield* Effect.die("The fixtures need Episodes in two different libraries");
        const clear = Effect.ignore(
          Effect.forEach([a, b, c], ({ id }) =>
            elsewhere.changeUpNext({ kind: "remove", episodeId: id }),
          ),
        );
        yield* Effect.addFinalizer(() => clear);

        yield* clear;
        const first = yield* openDevice();
        yield* eventually(() => expect(first.upNext()).toEqual([]));
        yield* first.editUpNext({ kind: "add", episode: a, at: "last" });
        yield* eventually(async () => expect(await run(elsewhere.readUpNext)).toEqual([a]));
        yield* first.cut;
        yield* first.editUpNext({ kind: "add", episode: b, at: "first" });
        yield* first.editUpNext({ kind: "remove", episodeId: a.id });
        expect(first.upNext()).toEqual([b.id]);
        yield* elsewhere.changeUpNext({ kind: "add", episode: c, at: "last" });

        const phone = yield* openDevice(first.storage);
        yield* eventually(() => expect(phone.upNext()).toEqual([b.id]));
        yield* phone.reconnect(requests);
        yield* eventually(() => expect(phone.hasConnection()).toBe(false));
        yield* phone.reconnect();
        yield* eventually(async () => {
          const saved = await run(elsewhere.readUpNext);
          expect(new Set(saved)).toEqual(new Set([b, c]));
          expect(new Set(phone.upNext())).toEqual(new Set([b.id, c.id]));
        });
      }),
  );
