import { it } from "@effect/vitest";
import {
  type AudioCapabilities,
  checkMusicLibrary,
  checkSourceConnection,
  makeFetchNetwork,
  makePretendStorage,
  startSourceConnection,
  type SourceSignIn,
} from "@soundfold/core";
import { makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { expect } from "vite-plus/test";

import { navidromeFixtureKey } from "./navidrome-fixture-key.ts";

const address = "http://127.0.0.1:14533";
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

const fixture = it.effect.skipIf(process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1");
const password = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("soundfold-test"),
} satisfies SourceSignIn;
const signIns = [
  password,
  { kind: "api-key", key: Redacted.make(navidromeFixtureKey) },
] satisfies ReadonlyArray<SourceSignIn>;

for (const credentials of signIns) {
  fixture(`Navidrome satisfies the Music Source connection checks with ${credentials.kind}`, () =>
    Effect.gen(function* () {
      const source = yield* makeNavidrome(network);
      const session = yield* checkSourceConnection({ source, signIn: [address, credentials] });
      expect(source.accountName(session)).toBe("fixture");
      yield* checkMusicLibrary(source);
    }),
  );
}

fixture(
  "requires confirmation for the exact address and remembers only the account in the browser",
  () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const sent: Array<string> = [];
      const start = Effect.gen(function* () {
        const source = yield* makeNavidrome({
          fetch: (request) =>
            Effect.sync(() => {
              sent.push(request.method);
            }).pipe(Effect.andThen(network.fetch(request))),
        });
        return yield* startSourceConnection("music", source, (url) => new URL(url), {
          local: storage,
        });
      });
      const credentials = signIns[0];
      if (!credentials) return yield* Effect.die("Missing fixture credentials");
      yield* Effect.scoped(
        Effect.gen(function* () {
          const running = yield* start;
          const error = yield* Effect.flip(running.signIn(address, password, address + "/other"));
          expect(error.reason).toBe("http-confirmation-required");
          expect(sent).toEqual([]);
          yield* running.signIn(address, password, address);
          expect(running.state.getState().source).toEqual({ address, username: "fixture" });
        }),
      );
      yield* Effect.scoped(
        Effect.gen(function* () {
          const running = yield* start;
          expect(running.state.getState().source).toBeUndefined();
          expect(running.state.getState().remembered).toEqual({ address, username: "fixture" });
        }),
      );
      expect(yield* storage.read({ area: "settings", key: "navidrome" })).toBe(
        JSON.stringify({ address, username: "fixture" }),
      );
    }),
);

fixture("uses a fresh salt when a listener retries a rejected password", () =>
  Effect.gen(function* () {
    const salts: Array<string | null> = [];
    const source = yield* makeNavidrome({
      fetch: (request) =>
        Effect.sync(() => {
          if (request.body) salts.push(new URLSearchParams(Redacted.value(request.body)).get("s"));
        }).pipe(Effect.andThen(network.fetch(request))),
    });
    const incorrect = Redacted.make("fixture-incorrect-password");
    const rejected = yield* Effect.flip(
      source.signIn(address, { ...password, password: incorrect }, () => Effect.void),
    );
    expect(rejected.reason).toBe("sign-in-required");
    expect(JSON.stringify(rejected)).not.toContain(Redacted.value(incorrect));
    yield* source.signIn(address, password, () => Effect.void);
    expect(salts).toHaveLength(2);
    expect(salts[0]).toMatch(/^[0-9a-f]{32}$/u);
    expect(salts[1]).toMatch(/^[0-9a-f]{32}$/u);
    expect(salts[0]).not.toBe(salts[1]);
  }),
);

fixture("reads the names, dates, covers and gains that Navidrome keeps", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readLibrary);
    const albums = parts.flatMap((part) => part.albums);
    const echoes = albums.find(({ title }) => title === "The Échoes 2");
    expect(echoes).toMatchObject({
      sortTitle: "echoes 2",
      artist: "Les Étincelles",
      year: 1998,
    });
    expect(echoes?.addedAt).toBeGreaterThan(Date.UTC(2020, 0));
    const tracks = parts.flatMap((part) => part.tracks);
    expect(tracks.filter(({ albumId }) => albumId === echoes?.id)).toMatchObject([
      { title: "The Départ 2", trackNumber: 1, trackGainDb: -6, albumGainDb: -2, trackPeak: 0.125 },
      { title: "The Départ 10", trackNumber: 2, trackGainDb: 3, albumGainDb: -2 },
    ]);

    const cover = yield* source.resolveCover(echoes?.coverId ?? "");
    const reply = yield* Effect.promise(() => fetch(Redacted.value(cover)));
    expect(reply.headers.get("content-type")).toMatch(/^image\//u);
    yield* Effect.promise(async () => reply.body?.cancel());
  }),
);

fixture("asks for the original, and converts only what the device can't play", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readLibrary);
    const albums = parts.flatMap((part) => part.albums);
    const tracks = parts.flatMap((part) => part.tracks);
    const listen = (album: string, capabilities: AudioCapabilities) =>
      Effect.gen(function* () {
        const { id } = albums.find(({ title }) => title === album) ?? {};
        const track = tracks.find(({ albumId }) => albumId === id);
        const { files } = yield* source.resolveTrack(track?.id ?? "", capabilities);
        const [{ url, contentType, codec, durationSeconds }] = files;
        expect(durationSeconds).toBeGreaterThan(4);
        const bytes = yield* Effect.promise(async () =>
          Buffer.from(await (await fetch(Redacted.value(url))).arrayBuffer()),
        );
        const format = new URL(Redacted.value(url)).searchParams.get("format");
        // What the first bytes of the file say it is.
        const start = /fLaC|ftyp/u.exec(bytes.toString("latin1", 0, 12))?.[0];
        return { contentType, codec, format, start };
      });
    const browser = [
      { contentType: "audio/flac", codec: "flac" },
      { contentType: "audio/mpeg", codec: "mp3" },
      { contentType: "audio/mp4", codec: "aac" },
    ];

    expect(yield* listen("The Échoes 2", browser)).toMatchObject({
      contentType: "audio/flac",
      codec: "flac",
      format: "raw",
      start: "fLaC",
    });
    // AAC and ALAC come in the same type of file.
    expect(yield* listen("La Brújula 10", browser)).toMatchObject({
      contentType: "audio/mp4",
      codec: "aac",
      format: "raw",
      start: "ftyp",
    });
    expect(yield* listen("A Méridian", browser)).toMatchObject({
      contentType: "audio/flac",
      codec: "flac",
      format: "flac",
      start: "fLaC",
    });
    expect(yield* listen("A Méridian", [])).toMatchObject({
      contentType: "audio/mpeg",
      codec: "mp3",
      format: "mp3",
    });
    const missing = yield* Effect.flip(source.resolveTrack("not-a-track", browser));
    expect(missing.reason).toBe("missing");
  }),
);

fixture("checks whether Navidrome saved a Track or album favourite", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readLibrary);
    const track = parts.flatMap((part) => part.tracks)[0];
    if (!track) return yield* Effect.die("Missing fixture Track");
    const items = [
      { kind: "track", id: track.id },
      { kind: "album", id: track.albumId },
    ] as const;
    const before = yield* source.readFavourites;
    for (const item of items) {
      const wasFavourite = before.some(({ kind, id }) => kind === item.kind && id === item.id);
      yield* Effect.gen(function* () {
        yield* source.setFavourite(item, true);
        expect(yield* source.readFavourites).toContainEqual(item);
        yield* source.setFavourite(item, false);
        expect(yield* source.readFavourites).not.toContainEqual(item);
      }).pipe(Effect.ensuring(Effect.orDie(source.setFavourite(item, wasFavourite))));
    }
    const missing = yield* Effect.flip(
      source.setFavourite({ kind: "track", id: "not-a-track" }, true),
    );
    expect(missing.reason).toBe("refused");
  }),
);
