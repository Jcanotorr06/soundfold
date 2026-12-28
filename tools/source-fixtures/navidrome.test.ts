import { it } from "@effect/vitest";
import {
  type AudioCapabilities,
  checkMusicLibrary,
  checkMusicFavourites,
  checkMusicPlays,
  checkSourceConnection,
  makeFetchNetwork,
  makePretendCovers,
  makePretendStorage,
  NetworkFailure,
  startMusicLibrary,
  startSourceConnection,
  type SourceSignIn,
} from "@soundfold/core";
import { makeNavidrome } from "@soundfold/sources";
import * as Deferred from "effect/Deferred";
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
      genres: ["Folk", "R&B"],
    });
    const artists = parts.flatMap((part) => part.artists);
    expect(artists).toMatchObject([{ title: "Les Étincelles", sortTitle: "etincelles" }]);
    expect(echoes?.artistIds).toEqual(artists.map(({ id }) => id));
    expect(echoes?.addedAt).toBeGreaterThan(Date.UTC(2020, 0));
    const tracks = parts.flatMap((part) => part.tracks);
    const albumTracks = tracks
      .filter(({ albumId }) => albumId === echoes?.id)
      .toSorted((a, b) => (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
    expect(albumTracks).toMatchObject([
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
        const track = tracks.find(
          ({ albumId, trackNumber }) => albumId === id && trackNumber === 1,
        );
        if (!track) return yield* Effect.die(`Missing first Track in fixture album ${album}`);
        const { files } = yield* source.resolveTrack(track.id, capabilities);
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

fixture("checks whether Navidrome saved a favourite Track, album or artist", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readLibrary);
    const track = parts.flatMap((part) => part.tracks)[0];
    if (!track) return yield* Effect.die("Missing fixture Track");
    yield* checkMusicFavourites(source, track);
    const missing = yield* Effect.flip(
      source.setFavourite({ kind: "track", id: "not-a-track" }, true),
    );
    expect(missing.reason).toBe("refused");
  }),
);

fixture("reports the original time and can read it back from Navidrome", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const parts = yield* Stream.runCollect(source.readLibrary);
    const track = parts.flatMap((part) => part.tracks)[0];
    if (!track) return yield* Effect.die("Missing fixture Track");
    yield* checkMusicPlays(source, track.id);
    yield* source.reportPlay("not-a-track", 1_700_000_000_123);
    const missing = yield* Effect.flip(source.readLastPlayedAt("not-a-track"));
    expect(missing.reason).toBe("missing");
  }),
);

for (const failure of ["lost reply", "inconclusive reply", "ok without a saved play"] as const) {
  fixture(`reconciles a Navidrome submission after ${failure}`, () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const readBack = yield* Deferred.make<void>();
      const rejected = yield* Deferred.make<void>();
      const counts: Array<number> = [];
      const targets: Array<string> = [];
      let firstId: string | undefined;
      let nextId: string | undefined;
      const source = yield* makeNavidrome({
        fetch: (request) =>
          Effect.gen(function* () {
            const url = new URL(Redacted.value(request.url));
            const params = new URLSearchParams(request.body && Redacted.value(request.body));
            const id = params.get("id");
            const submitting = url.pathname === "/rest/scrobble";
            if (submitting && id) targets.push(id);
            const original = id === firstId;
            if (submitting && original && failure === "inconclusive reply")
              return yield* new NetworkFailure({ reason: "unreachable" });
            const rewritten = submitting && original && failure === "ok without a saved play";
            if (rewritten) params.set("id", "not-a-track");
            const reply = yield* network.fetch(
              rewritten ? { ...request, body: Redacted.make(params.toString()) } : request,
            );
            const body = reply.body as {
              "subsonic-response": { status: string; song?: { playCount?: number } };
            };
            if (submitting && original) {
              expect(body["subsonic-response"].status).toBe("ok");
              if (failure === "lost reply")
                return yield* new NetworkFailure({ reason: "unreachable" });
            }
            if (url.pathname === "/rest/getSong" && original)
              counts.push(body["subsonic-response"].song?.playCount ?? 0);
            if (url.pathname === "/rest/getSong" && id === nextId && targets.includes(id))
              yield* Deferred.succeed(readBack, undefined);
            return reply;
          }),
      });
      const connection = yield* startSourceConnection("music", source, (url) => new URL(url), {
        local: storage,
      });
      yield* connection.signIn(address, password, address);
      const owner = connection.state.getState().source;
      const tracks = (yield* Stream.runCollect(source.readLibrary)).flatMap((part) => part.tracks);
      const [first, second] = tracks;
      if (!first || !second || !owner)
        return yield* Effect.die("Missing fixture Tracks or account");
      firstId = first.id;
      nextId = second.id;
      const library = yield* startMusicLibrary(source, connection.state, {
        storage,
        openCovers: () => makePretendCovers,
        tell: (notice) =>
          notice.type === "play-refused"
            ? Effect.asVoid(Deferred.succeed(rejected, undefined))
            : Effect.void,
      });
      const { plays } = library;
      if (!plays) return yield* Effect.die("Missing play reporting");
      const playedAt = Date.now();
      for (const track of [first, second]) {
        yield* plays.record(owner, track, playedAt);
      }
      yield* Deferred.await(readBack);
      expect(targets).toEqual([first.id, second.id]);
      const [before] = counts;
      expect(counts).toEqual([before, (before ?? 0) + (failure === "lost reply" ? 1 : 0)]);
      expect(yield* Deferred.isDone(rejected)).toBe(failure === "ok without a saved play");
    }),
  );
}
