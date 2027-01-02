import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { startCore } from "./core.ts";
import { makeDiagnostics } from "./diagnostics.ts";
import { type ExportFacts, reportAddress, writeExport } from "./diagnostics-export.ts";
import { logProblem } from "./observability.ts";
import { Player, PlayerFailure } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import { makeSettings } from "./settings.ts";
import type { SourceStatus } from "./source-connection.ts";
import { MusicSource, SourceFailure, type Track } from "./sources.ts";

const track = (id: string): Track => ({
  id,
  title: `Hidden ${id}`,
  albumId: "hidden-album",
  artist: "Hidden Artist",
  artistIds: ["hidden-artist"],
  durationSeconds: 180,
});

const connected: SourceStatus = {
  source: { address: "https://music.hidden.example:4533/base", username: "Rosalind" },
  storageUnavailable: false,
  reachability: {
    failure: undefined,
    lastReached: 30_000,
    showInLibrary: false,
    checking: false,
  },
  pendingEdits: 2,
};
const rejected: SourceStatus = {
  remembered: { address: "http://192.168.7.77:13378", username: "Franklin" },
  storageUnavailable: false,
  reachability: {
    failure: "sign-in-required",
    lastReached: undefined,
    showInLibrary: false,
    checking: false,
  },
  pendingPositions: 1,
};

const source = (status: SourceStatus, version?: string) => ({
  state: { getState: () => status },
  serverVersion: () => version,
});

/** An app that plays one of two Tracks, and has a record. */
const openApp = Effect.gen(function* () {
  const diagnostics = yield* makeDiagnostics;
  yield* diagnostics.open(yield* makePretendStorage, () => ["Rosalind", "Kitchen Radio"]);
  const settings = yield* makeSettings;
  yield* Effect.ignore(
    settings.change({
      deviceName: "Kitchen Radio",
      bookSpeed: 1.4,
      hiddenLibraries: ["hidden-library"],
    }),
  );
  const file = {
    url: Redacted.make("https://music.hidden.example/rest/stream"),
    durationSeconds: 180,
    // The second word is no format, and servers can send anything.
    contentType: "audio/flac hidden-format",
  };
  const core = yield* startCore.pipe(
    Effect.provideService(Player, (yield* makePretendPlayer).player),
    Effect.provideService(MusicSource, {
      resolveTrack: () => Effect.succeed({ files: [file] as const }),
    }),
  );
  const facts: ExportFacts = {
    app: "Browser",
    version: "0.1.0",
    system: "Firefox 140 on Windows",
    settings: settings.state.getState(),
    running: {
      core,
      sources: {
        music: source(connected, "0.66.0 (abc123)"),
        "books-and-shows": source(rejected),
      },
      libraries: {
        music: { sizes: () => ({ Tracks: 50_000, albums: 1005 }) },
        books: { sizes: () => ({ Books: 12 }) },
        shows: { sizes: () => ({ Shows: 3 }) },
      },
      downloads: { summary: Effect.succeed({ count: 12, unfinished: 2, bytes: 1_234_567_890 }) },
    },
  };
  return {
    diagnostics,
    core,
    facts,
    note: (work: Effect.Effect<void>) =>
      Effect.andThen(diagnostics.record(work), TestClock.adjust(0)),
  };
});

it.effect("an export has what helps, and none of the private details planted in it", () =>
  Effect.gen(function* () {
    const { diagnostics, core, facts, note } = yield* openApp;
    yield* Effect.ignore(core.commands.player.playTracks([track("song-a"), track("song-b")], 1));
    yield* TestClock.adjust("1 minute");
    yield* note(
      logProblem("player.failed", {
        error: new PlayerFailure({ reason: "media-missing" }),
        item: { kind: "track", id: "song-a" },
        detail: { message: "The decoder gave up on song-a", hide: [] },
      }),
    );
    yield* note(
      logProblem("player.failed", {
        error: new PlayerFailure({ reason: "connection" }),
        item: { kind: "track", id: "song-b" },
        detail: {
          message:
            "Rosalind on Kitchen Radio got no answer from https://music.hidden.example/rest/stream?u=Rosalind",
          hide: [],
        },
      }),
    );
    yield* note(
      logProblem("reply.malformed", {
        item: { kind: "book", id: "1f0c9a52-7d3e-4b1a-9c55-0a1b2c3d4e5f" },
        detail: { message: "Nothing for 77770000-1111-4222-8333-abcdefabcdef", hide: [] },
      }),
    );
    yield* note(
      logProblem("server.stream", {
        error: new SourceFailure({ reason: "server-error" }),
        status: 503,
        item: { kind: "track", id: "song-a" },
      }),
    );
    const text = yield* writeExport(diagnostics, facts);

    expect(text).not.toMatch(
      /hidden|rosalind|franklin|kitchen|192\.168|4533|13378|song-|1f0c9a52|7777|abcdef/iu,
    );
    expect(text).toContain("Soundfold 0.1.0, Browser");
    expect(text).toContain("Firefox 140 on Windows");
    expect(text).toContain("Navidrome server: 0.66.0 (abc123), HTTPS, public address, connected");
    expect(text).toContain("2 edits and 0 positions waiting");
    expect(text).toContain("Audiobookshelf server: HTTP, local address, sign-in-required");
    expect(text).toContain("50000 Tracks");
    expect(text).toContain("Downloads: 12, 2 of them unfinished, 1234.6 MB");
    expect(text).toMatch(/Queue of 2 Tracks/u);
    expect(text).toMatch(/Current: Track \d, music, audio\/flac/u);
    expect(text).toContain("bookSpeed 1.4");
    expect(text).toContain("HTTP 503");

    // The same one everywhere, also in a library's own message.
    const lines = text.split("\n");
    const failures = lines.filter((line) => /player\.failed|server\.stream/u.test(line));
    const [first, second, third] = failures.map((line) => / · (Track \d)/u.exec(line)?.[1]);
    expect(first).toBe(third);
    expect(first).not.toBe(second);
    expect(failures[0]).toContain(`The decoder gave up on ${first}`);
    expect(text).toContain(`Current: ${second},`);
    expect(text).toContain("Book 1");
  }),
);

it.effect("an address of a home network counts as local, however it is written", () =>
  Effect.gen(function* () {
    const { diagnostics, facts } = yield* openApp;
    const kindOf = (address: string) =>
      Effect.gen(function* () {
        const status = { ...connected, source: { address, username: "Rosalind" } };
        const { running } = facts;
        if (!running) return undefined;
        const music = { ...running.sources.music, state: { getState: () => status } };
        const text = yield* writeExport(diagnostics, {
          ...facts,
          running: { ...running, sources: { ...running.sources, music } },
        });
        return /Navidrome server: (?:\S+ )*(local|public) address/u.exec(text)?.[1];
      });
    for (const address of [
      "http://localhost:4533",
      "http://127.0.0.1",
      "http://10.0.0.2/music",
      "http://172.20.1.1",
      "https://100.101.102.103",
      "http://nas:4533",
      "https://nas.local",
      "https://music.home.arpa",
      "http://[::1]:4533",
      "http://[fd12:3456::7]:4533",
      "http://[fe80::1]",
    ])
      expect([address, yield* kindOf(address)]).toEqual([address, "local"]);
    for (const address of [
      "https://music.example.org",
      "https://172.32.1.1",
      "https://100.128.0.1",
      "https://10.example.org",
      "https://[2001:db8::1]:4533",
    ])
      expect([address, yield* kindOf(address)]).toEqual([address, "public"]);
  }),
);

it.effect("an export can be made before anything runs", () =>
  Effect.gen(function* () {
    const { diagnostics, facts } = yield* openApp;
    const { running: _running, ...rest } = facts;
    expect(yield* writeExport(diagnostics, rest)).toContain("Soundfold 0.1.0, Browser");
  }),
);

it.effect("an item has one stand-in, however it was come across", () =>
  Effect.gen(function* () {
    const { diagnostics, facts, note } = yield* openApp;
    for (const kind of ["listed book", "book"])
      yield* note(logProblem("reply.malformed", { item: { kind, id: "hidden-book" } }));
    for (const kind of ["Up Next Episode", "new episode"])
      yield* note(logProblem("reply.malformed", { item: { kind, id: "hidden-episode" } }));
    const text = yield* writeExport(diagnostics, facts);
    const names = text
      .split("\n")
      .filter((line) => line.includes("reply.malformed"))
      .map((line) => / · ((?:Item|Book|Episode) \d)/u.exec(line)?.[1]);
    expect(names).toEqual(["Book 1", "Book 1", "Episode 1", "Episode 1"]);
  }),
);

it("a report says only the version and the app", () => {
  expect(reportAddress({ app: "Android phone", version: "0.1.0+2" })).toBe(
    "https://github.com/Jcanotorr06/soundfold/issues/new?template=problem.yml&version=0.1.0%2B2&app=Android%20phone",
  );
});
