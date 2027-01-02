import { it } from "@effect/vitest";
import {
  type AudioCapabilities,
  audioReplyFailure,
  checkMusicLibrary,
  checkMusicFavourites,
  checkMusicPlaylists,
  checkMusicPlays,
  checkSharedQueue,
  checkSourceConnection,
  makeFetchNetwork,
  makePretendCovers,
  makePretendPlayer,
  makePretendStorage,
  NetworkFailure,
  type NetworkService,
  MusicOnDevice,
  MusicSource,
  type Notice,
  Player,
  startCore,
  startMusicLibrary,
  startSourceConnection,
  type SourceSignIn,
  type Track,
} from "@soundfold/core";
import { makeNavidrome } from "@soundfold/sources";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { expect, vi } from "vite-plus/test";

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
      // The server's clock is compared with this one.
      yield* TestClock.setTime(Date.now());
      const source = yield* makeNavidrome(network);
      const session = yield* checkSourceConnection({ source, signIn: [address, credentials] });
      expect(source.accountName(session)).toBe("fixture");
      const { id } = yield* checkMusicLibrary(source);
      const other = yield* makeNavidrome(network);
      yield* other.signIn(address, password, () => Effect.void);
      yield* checkSharedQueue(source, other, id);
    }),
  );
}

const byId = (one: { readonly id: string }, other: { readonly id: string }) =>
  one.id < other.id ? -1 : 1;

function withoutLibrary<Item extends { readonly libraryId?: string }>(item: Item) {
  const { libraryId, ...rest } = item;
  expect(libraryId).toBe("1");
  return rest;
}

fixture("the newest albums and their Tracks are the same as in the whole library", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const inLibraries = yield* Stream.runCollect(source.readLibrary);
    // Only a full read asks which of the server's libraries each is in.
    const whole = inLibraries.map((part) => ({
      albums: part.albums.map(withoutLibrary),
      tracks: part.tracks.map(withoutLibrary),
    }));
    const [first, ...others] = yield* Stream.runCollect(source.readMusicForHome);
    const albums = whole.flatMap((part) => part.albums);
    expect(first?.albums).toEqual(
      albums.toSorted((one, other) => (other.addedAt ?? 0) - (one.addedAt ?? 0)).slice(0, 20),
    );
    expect(others.flatMap((part) => part.tracks).toSorted(byId)).toEqual(
      whole
        .flatMap((part) => part.tracks)
        .filter(({ albumId }) => first?.albums.some(({ id }) => id === albumId))
        .toSorted(byId),
    );
  }),
);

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
        const [{ url, contentType, codec, durationSeconds, bytes: said }] = files;
        expect(durationSeconds).toBeGreaterThan(4);
        const bytes = yield* Effect.promise(async () =>
          Buffer.from(await (await fetch(Redacted.value(url))).arrayBuffer()),
        );
        const format = new URL(Redacted.value(url)).searchParams.get("format");
        // What the first bytes of the file say it is.
        const start = /fLaC|ftyp/u.exec(bytes.toString("latin1", 0, 12))?.[0];
        // The size of a conversion isn't known.
        expect(said).toBe(format === "raw" ? bytes.length : undefined);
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

for (const failure of ["lost reply", "lost submission", "ok without a saved play"] as const) {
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
            const isFirst = targets.length === 1;
            if (submitting && original && isFirst && failure === "lost submission")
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
      if (failure === "lost submission") {
        yield* settled(() => counts.length >= 2);
        yield* plays.refresh;
      }
      yield* Deferred.await(readBack);
      const [before = 0] = counts;
      if (failure === "lost submission") {
        expect(targets).toEqual([first.id, first.id, second.id]);
        expect(counts).toEqual([before, before, before, before + 1]);
      } else {
        expect(targets).toEqual([first.id, second.id]);
        expect(counts).toEqual([before, before + (failure === "lost reply" ? 1 : 0)]);
      }
      expect(yield* Deferred.isDone(rejected)).toBe(failure === "ok without a saved play");
    }),
  );
}

/** Asks Navidrome directly, for what Soundfold itself can't do. */
const ask = (endpoint: string, params: Record<string, string>, songIds: Array<string> = []) =>
  Effect.promise(async () => {
    const body = new URLSearchParams({
      u: "fixture",
      p: "soundfold-test",
      v: "1.16.1",
      c: "soundfold-fixtures",
      f: "json",
      ...params,
    });
    for (const id of songIds) body.append("songId", id);
    const reply = await fetch(`${address}/rest/${endpoint}`, { method: "POST", body });
    const { "subsonic-response": response } = (await reply.json()) as {
      "subsonic-response": { status: string; playlist?: { id: string } };
    };
    expect(response.status).toBe("ok");
    return response.playlist;
  });

/** A playlist of the listener's own that is gone after the test. */
const makePlaylist = (songIds: Array<string> = []) =>
  Effect.acquireRelease(
    Effect.gen(function* () {
      const created = yield* ask("createPlaylist", { name: "Fixture temporary" }, songIds);
      return created?.id ?? (yield* Effect.die("Navidrome didn't create a playlist"));
    }),
    (id) => ask("deletePlaylist", { id }),
  );

const settled = (condition: () => boolean) =>
  Effect.promise(() => vi.waitFor(() => expect(condition()).toBe(true), { timeout: 60_000 }));

/** The app's library, signed in, with the notices it shows. */
const openLibrary = Effect.fnUntraced(function* (
  fetchReply: NetworkService["fetch"] = network.fetch,
) {
  const storage = yield* makePretendStorage;
  const source = yield* makeNavidrome({ fetch: fetchReply });
  const connection = yield* startSourceConnection("music", source, (url) => new URL(url), {
    local: storage,
  });
  yield* connection.signIn(address, password, address);
  const tracks = (yield* Stream.runCollect(source.readLibrary)).flatMap((part) => part.tracks);
  const [first, second] = tracks.map(({ id }) => id);
  if (first === undefined || second === undefined)
    return yield* Effect.die("Missing fixture Tracks");
  const notices: Array<Notice["type"]> = [];
  const library = yield* startMusicLibrary(source, connection.state, {
    storage,
    openCovers: () => makePretendCovers,
    tell: ({ type }) => Effect.sync(() => void notices.push(type)),
  });
  const { addToPlaylist } = library;
  if (!addToPlaylist) return yield* Effect.die("Missing playlists");
  return { source, library, addToPlaylist, notices, first, second };
});

for (const credentials of signIns) {
  fixture(`adds Tracks to a Navidrome playlist with ${credentials.kind}`, () =>
    Effect.gen(function* () {
      const id = yield* makePlaylist();
      const source = yield* makeNavidrome(network);
      yield* source.signIn(address, credentials, () => Effect.void);
      const tracks = (yield* Stream.runCollect(source.readLibrary)).flatMap((part) => part.tracks);
      yield* checkMusicPlaylists(
        {
          ...source,
          // The fixture account's other playlists stay as they are.
          readPlaylists: Effect.map(source.readPlaylists, ({ items, unreadable }) => ({
            items: items.filter((playlist) => playlist.id === id),
            unreadable,
          })),
        },
        tracks[0]?.id ?? "",
      );
    }),
  );
}

fixture("shows whose a public playlist is, and edits neither that nor a smart one", () =>
  Effect.gen(function* () {
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, password, () => Effect.void);
    const { items } = yield* source.readPlaylists;
    const named = (title: string) => items.find((playlist) => playlist.title === title);
    expect(named("Fixture Own")).toMatchObject({ editable: true });
    expect(named("Fixture Own")?.owner).toBeUndefined();
    const shared = named("Fixture Shared");
    expect(shared).toMatchObject({ owner: "fixture-admin", editable: false });
    const smart = named("Fixture Smart");
    expect(smart).toMatchObject({ editable: false });
    expect(smart?.owner).toBeUndefined();
    for (const playlist of [shared, smart]) {
      const { trackIds } = yield* source.readPlaylist(playlist?.id ?? "");
      expect(trackIds.length).toBeGreaterThan(0);
      const refused = yield* Effect.flip(
        source.addPlaylistTracks(playlist?.id ?? "", trackIds.slice(0, 1)),
      );
      expect(refused.reason).toBe("refused");
    }
  }),
);

fixture("an administrator doesn't see what other people keep private", () =>
  Effect.gen(function* () {
    const id = yield* makePlaylist();
    const source = yield* makeNavidrome(network);
    yield* source.signIn(address, { ...password, username: "fixture-admin" }, () => Effect.void);
    const { items } = yield* source.readPlaylists;
    expect(items.some((playlist) => playlist.id === id)).toBe(false);
    expect(items.find(({ title }) => title === "Fixture Shared")?.owner).toBeUndefined();
  }),
);

fixture(
  "adds more Tracks than fit in one request, in order, and none twice after a lost reply",
  () =>
    Effect.gen(function* () {
      const id = yield* makePlaylist();
      let added = 0;
      const { source, library, addToPlaylist, notices, first, second } = yield* openLibrary(
        (request) =>
          Effect.gen(function* () {
            const reply = yield* network.fetch(request);
            if (!Redacted.value(request.url).endsWith("/updatePlaylist")) return reply;
            added += 1;
            // Navidrome has them, but Soundfold can't know.
            if (added === 2) return yield* new NetworkFailure({ reason: "unreachable" });
            return reply;
          }),
      );
      yield* settled(() => library.playlist(id) !== undefined);

      // Navidrome takes no part of a request that is too long.
      const tooMany = yield* Effect.flip(
        source.addPlaylistTracks(id, Array<string>(10_000).fill(first)),
      );
      expect(tooMany.reason).toBe("invalid-reply");
      expect((yield* source.readPlaylist(id)).trackIds).toEqual([]);
      added = 0;

      const wanted = Array.from({ length: 12_000 }, (_, index) =>
        index % 7 === 0 || index > 11_000 ? second : first,
      );
      expect(yield* addToPlaylist(id, wanted)).toBe(true);
      yield* settled(() => added === 2);
      yield* library.setForeground(true);
      yield* settled(() => added === 3);
      expect((yield* source.readPlaylist(id)).trackIds).toEqual(wanted);
      expect(notices).toEqual([]);
    }).pipe(TestClock.withLive),
  180_000,
);

fixture("says so when Navidrome silently leaves out what was added", () =>
  Effect.gen(function* () {
    const id = yield* makePlaylist();
    const { source, library, addToPlaylist, notices } = yield* openLibrary();
    yield* settled(() => library.playlist(id) !== undefined);
    yield* addToPlaylist(id, ["not-a-track"]);
    yield* settled(() => notices.length > 0);
    expect(notices).toEqual(["playlist-refused"]);
    expect((yield* source.readPlaylist(id)).trackIds).toEqual([]);
  }),
);

const withWrongKey = (text: string) => text.replaceAll(navidromeFixtureKey, "nds_wrong");

/** Plays Tracks up to where a player finds out whether the server's reply is audio. */
const playFrom = Effect.fnUntraced(function* (
  choose: (tracks: ReadonlyArray<Track>) => ReadonlyArray<Track>,
  /** Whether the server stops accepting the key once it has said how to play the first one. */
  losesKey: boolean,
) {
  let isRejected = false;
  const source = yield* makeNavidrome({
    fetch: (request) =>
      network.fetch(
        isRejected && request.body
          ? { ...request, body: Redacted.make(withWrongKey(Redacted.value(request.body))) }
          : request,
      ),
  });
  const key = Redacted.make(navidromeFixtureKey);
  const session = yield* source.signIn(address, { kind: "api-key", key }, (signedIn) =>
    Effect.succeed(signedIn),
  );
  const parts = yield* Stream.runCollect(source.readLibrary);
  const tracks = choose(parts.flatMap((part) => part.tracks));

  const replies: Array<string | null> = [];
  const { player } = yield* makePretendPlayer;
  const shown: Array<Notice> = [];
  const account = { address, username: source.accountName(session) ?? "" };
  const core = yield* startCore.pipe(
    Effect.provideService(MusicSource, source),
    Effect.provideService(MusicOnDevice, {
      connection: {
        getState: () => ({ source: account, storageUnavailable: false }),
        subscribe: () => () => {},
      },
      covers: { shown: () => undefined, load: () => Effect.succeed("") },
      storage: yield* makePretendStorage,
      settings: { getState: () => ({ replayGain: "off" }), subscribe: () => () => {} },
      notices: {
        show: (notice) => Effect.sync(() => void shown.push(notice)),
        clear: () => Effect.void,
      },
      deviceName: () => "Fixture",
    }),
    Effect.provideService(Player, {
      ...player,
      prepare: (plan) =>
        player.prepare({
          ...plan,
          resolve: Effect.fnUntraced(function* (item) {
            const media = yield* plan.resolve(item);
            isRejected = losesKey;
            const url = Redacted.value(media.files[0].url);
            const reply = yield* Effect.promise(() => fetch(isRejected ? withWrongKey(url) : url));
            yield* Effect.promise(async () => reply.body?.cancel());
            const type = reply.headers.get("content-type");
            replies.push(type);
            const failure = audioReplyFailure(reply.status, type);
            return failure ? yield* failure : media;
          }),
        }),
    }),
  );
  yield* Effect.ignore(core.commands.player.playTracks(tracks, 0));
  yield* settled(() => shown.length > 0);
  return { shown, replies, player: () => core.state.getState().player };
});

fixture("a key that is rejected while playing isn't taken for a broken Track", () =>
  Effect.gen(function* () {
    const { shown, replies, player } = yield* playFrom((tracks) => tracks.slice(0, 3), true);
    // It looks like a file that can't be played.
    expect(replies).toEqual(["application/json"]);
    expect(shown).toMatchObject([{ type: "playback-stopped", reason: "sign-in-required" }]);
    expect(player()).toMatchObject({ index: 0, status: "failed" });
  }).pipe(TestClock.withLive),
);

fixture("a Track that the server doesn't have is skipped", () =>
  Effect.gen(function* () {
    const { shown, player } = yield* playFrom(
      ([first, second]) =>
        first && second ? [{ ...first, id: "not-a-track", title: "Gone" }, second] : [],
      false,
    );
    expect(shown).toMatchObject([{ type: "track-skipped", title: "Gone" }]);
    yield* settled(() => player().index === 1 && player().status === "playing");
  }).pipe(TestClock.withLive),
);
