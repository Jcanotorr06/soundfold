import { it } from "@effect/vitest";
import {
  makeFetchNetwork,
  makePretendCovers,
  makePretendStorage,
  type NetworkService,
  type ServerReply,
  type SourceSignIn,
  type SourceStatus,
  startBooksAndShows,
  startMusicLibrary,
} from "@soundfold/core";
import { makeAudiobookshelf, makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { expect, vi } from "vite-plus/test";

const real = makeFetchNetwork(
  (url, options) => {
    const controller = new AbortController();
    return {
      response: fetch(url, { ...options, signal: controller.signal }),
      cancel: () => controller.abort(),
    };
  },
  () => "unreachable",
);
const fixture = it.effect.skipIf(process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1");
const credentials = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("soundfold-test"),
} satisfies SourceSignIn;

/** A long list loses its end on the way, and a short one arrives. */
const half = <Item>(items: ReadonlyArray<Item>) =>
  items.length > 2 ? items.slice(0, Math.floor(items.length / 2)) : items;

const MusicReply = Schema.Struct({
  "subsonic-response": Schema.Struct({ searchResult3: Schema.optionalKey(Schema.Unknown) }),
});
const Songs = Schema.Struct({ song: Schema.optionalKey(Schema.Array(Schema.Unknown)) });
/** Changes what Navidrome says that is in its library, and leaves everything else. */
const inMusic = (change: (found: object) => object) => (reply: ServerReply) => {
  const { "subsonic-response": said } = Schema.decodeUnknownSync(MusicReply)(reply.body);
  const body = reply.body as { "subsonic-response": object };
  return {
    ...reply,
    body: {
      "subsonic-response": {
        ...body["subsonic-response"],
        searchResult3: change(said.searchResult3 as object),
      },
    },
  };
};

const Listed = Schema.Struct({ results: Schema.Array(Schema.Unknown), total: Schema.Finite });
/** The same for what Audiobookshelf lists. */
const inList =
  (change: (list: typeof Listed.Type) => typeof Listed.Type) => (reply: ServerReply) => ({
    ...reply,
    body: { ...(reply.body as object), ...change(Schema.decodeUnknownSync(Listed)(reply.body)) },
  });
const failed = (reply: ServerReply): ServerReply => ({ ...reply, status: 500, body: "" });

/** The real server, whose replies about one part of its address can be damaged on their way. */
function makeDamagedNetwork(isAboutLibrary: (address: string) => boolean) {
  let damage: ((reply: ServerReply, address: string) => ServerReply) | undefined;
  let damaged = 0;
  const network: NetworkService = {
    fetch: (request) =>
      Effect.map(real.fetch(request), (reply) => {
        const address = Redacted.value(request.url);
        if (!damage || !isAboutLibrary(address)) return reply;
        damaged += 1;
        return damage(reply, address);
      }),
  };
  return {
    network,
    damaged: () => damaged,
    setDamage: (next: typeof damage) => {
      damage = next;
      damaged = 0;
    },
  };
}

/** Signed in from the start, and for good. */
function connectionTo(address: string) {
  const status: SourceStatus = {
    source: { address, username: credentials.username },
    storageUnavailable: false,
  };
  return { getState: () => status, subscribe: () => () => {} };
}

const isWhole = (state: { readonly getState: () => { readonly status: string } }) =>
  Effect.promise(() => vi.waitFor(() => expect(state.getState().status).toBe("whole"), 5000));

fixture("no damaged reply from Navidrome removes anything", () =>
  Effect.gen(function* () {
    const address = "http://127.0.0.1:14533";
    const { network, setDamage, damaged } = makeDamagedNetwork((url) => url.includes("/search3"));
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, credentials, () => Effect.void);
    const library = yield* startMusicLibrary(source, connectionTo(address), {
      storage: yield* makePretendStorage,
      openCovers: () => makePretendCovers,
    });
    yield* isWhole(library.state);
    const shown = () => ({
      albums: library.albums("name").map(({ id }) => id),
      tracks: library.tracks("name").map(({ id }) => id),
    });
    const before = shown();
    expect(before.tracks.length).toBeGreaterThan(1);

    for (const [name, damage] of [
      ["failed", failed],
      ["empty", inMusic(() => ({}))],
      [
        "partial",
        inMusic((found) => ({
          ...found,
          song: half(Schema.decodeSync(Songs)(found).song ?? []),
        })),
      ],
    ] as const) {
      setDamage(damage);
      yield* library.checkAll;
      expect(damaged(), name).toBeGreaterThan(0);
      expect(shown(), name).toEqual(before);
    }
    setDamage(undefined);
    yield* library.checkAll;
    expect(shown()).toEqual(before);
  }).pipe(Effect.scoped),
);

fixture("no damaged reply from Audiobookshelf removes anything", () =>
  Effect.gen(function* () {
    const address = "http://127.0.0.1:14378";
    const { network, setDamage, damaged } = makeDamagedNetwork((url) => url.includes("/items?"));
    const source = yield* makeAudiobookshelf(network);
    yield* source.signIn(address, credentials, () => Effect.void);
    const connection = connectionTo(address);
    const owner = { address, username: credentials.username };
    const library = yield* startBooksAndShows(source, connection, {
      storage: yield* makePretendStorage,
      openCovers: () => makePretendCovers,
    });
    yield* isWhole(library.books.state);
    yield* isWhole(library.shows.state);
    const shown = () => ({
      books: library.books.books("name").map(({ id }) => id),
      shows: library.shows.shows("name").map(({ id }) => id),
    });
    const before = shown();
    expect(before.books.length).toBeGreaterThan(1);
    expect(before.shows.length).toBeGreaterThan(0);
    const second = library.books.serverLibraries()[1];
    expect(second).toBeDefined();

    for (const [name, damage] of [
      ["failed", failed],
      ["empty", inList(() => ({ results: [], total: 0 }))],
      ["partial", inList(({ results, total }) => ({ results: half(results), total }))],
      [
        "one library empty",
        (reply: ServerReply, url: string) =>
          url.includes(`/${second?.id}/`)
            ? inList(() => ({ results: [], total: 0 }))(reply)
            : reply,
      ],
    ] as const) {
      setDamage(damage);
      yield* library.checkAll;
      expect(damaged(), name).toBeGreaterThan(0);
      expect(shown(), name).toEqual(before);
      const gone = before.books.filter((id) => library.books.isGone(id, owner));
      expect(gone, name).toEqual([]);
    }
    setDamage(undefined);
    yield* library.checkAll;
    expect(shown()).toEqual(before);
  }).pipe(Effect.scoped),
);
