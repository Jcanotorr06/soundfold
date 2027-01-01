import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { createStore } from "zustand/vanilla";
import { startCore } from "./core.ts";
import { describeEntry, type DiagnosticsEntry, makeDiagnostics } from "./diagnostics.ts";
import { Network, requestServer } from "./network.ts";
import { logOperation, logProblem } from "./observability.ts";
import type { ListeningState } from "./listening.ts";
import { idlePlayer, Player, PlayerFailure, playerFailure } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendStorage } from "./pretend-storage.ts";
import { recentProblems } from "./recent-problems.ts";
import { MusicSource, SourceFailure } from "./sources.ts";
import { StorageFailure, type StorageChange, type StorageService } from "./storage.ts";

const DAY = 86_400_000;
const unreachable = Effect.fail(new SourceFailure({ reason: "unreachable" }));

/** Runs the record as an app does, until the app is closed or killed. */
const openRecord = Effect.fnUntraced(function* (
  storage: StorageService,
  privateWords: ReadonlyArray<string> = [],
) {
  const app = yield* Scope.make();
  const diagnostics = yield* Scope.provide(makeDiagnostics, app);
  yield* Scope.provide(
    diagnostics.open(storage, () => privateWords),
    app,
  );
  yield* TestClock.adjust(0);
  return {
    ...diagnostics,
    entries: () => diagnostics.state.getState().entries,
    /** Runs something that goes wrong, and waits until that is recorded. */
    note: <A, E>(work: Effect.Effect<A, E>) =>
      Effect.andThen(diagnostics.record(Effect.exit(work)), TestClock.adjust(0)),
    app,
    close: Scope.close(app, Exit.void),
  };
});

it.effect("a failed command or request is recorded, and is there after a restart", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const first = yield* openRecord(storage);
    yield* TestClock.adjust("1 minute");
    yield* first.note(logOperation("command.later.feature", unreachable));
    yield* first.note(
      requestServer("later.request", { url: Redacted.make("https://x.test"), method: "GET" }, () =>
        Effect.fail(new SourceFailure({ reason: "server-error" })),
      ).pipe(
        Effect.annotateLogs({ source: "music" }),
        Effect.provideService(Network, {
          fetch: () => Effect.succeed({ status: 502, body: undefined }),
        }),
      ),
    );
    yield* first.note(logOperation("command.later.success", Effect.void));
    const expected = [
      {
        time: 60_000,
        until: 60_000,
        times: 1,
        operation: "command.later.feature",
        error: "SourceFailure",
        reason: "unreachable",
      },
      {
        time: 60_000,
        until: 60_000,
        times: 1,
        operation: "server.later.request",
        error: "SourceFailure",
        reason: "server-error",
        status: 502,
        source: "music",
      },
    ];
    expect(first.entries()).toEqual(expected);

    // Killed: its scope is never closed.
    const second = yield* openRecord(storage);
    expect(second.entries()).toEqual(expected);
  }),
);

it.effect("what was noted before storage opened isn't lost", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const app = yield* Effect.scope;
    const diagnostics = yield* makeDiagnostics;
    yield* diagnostics.record(Effect.ignore(logOperation("command.early", unreachable)));
    yield* Scope.provide(
      diagnostics.open(storage, () => []),
      app,
    );
    yield* TestClock.adjust(0);
    expect(diagnostics.state.getState().entries).toMatchObject([{ operation: "command.early" }]);
  }),
);

it.effect("a problem that goes on is one entry, and one that comes back later is another", () =>
  Effect.gen(function* () {
    const record = yield* openRecord(yield* makePretendStorage);
    const fail = record.note(logOperation("command.again", unreachable));
    yield* fail;
    yield* TestClock.adjust("5 minutes");
    yield* fail;
    yield* TestClock.adjust("5 minutes");
    yield* fail;
    yield* TestClock.adjust("1 hour");
    yield* fail;
    expect(record.entries()).toMatchObject([
      { time: 0, until: 600_000, times: 3 },
      { time: 4_200_000, until: 4_200_000, times: 1 },
    ]);
  }),
);

it.effect("entries go after 7 days, also when nothing else goes wrong", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const record = yield* openRecord(storage);
    yield* record.note(logOperation("command.old", unreachable));
    yield* TestClock.adjust(3 * DAY);
    yield* record.note(logOperation("command.new", unreachable));
    yield* TestClock.adjust(4 * DAY + 3_600_000);
    expect(record.entries()).toMatchObject([{ operation: "command.new" }]);
    yield* record.close;
    yield* TestClock.adjust(4 * DAY);
    expect((yield* openRecord(storage)).entries()).toEqual([]);
  }),
);

it.effect("it keeps at most 5 MB, and the newest entries", () =>
  Effect.gen(function* () {
    const stored = new Map<string, string>();
    const storage: StorageService = {
      read: ({ area, key }) => Effect.sync(() => stored.get(`${area}/${key}`)),
      keys: () => Effect.succeed([]),
      write: (changes) =>
        Effect.sync(() => {
          for (const { area, key, value } of changes)
            if (value === undefined) stored.delete(`${area}/${key}`);
            else stored.set(`${area}/${key}`, value);
        }),
    };
    const record = yield* openRecord(storage);
    const error = new StorageFailure({ reason: "full" });
    const noted = 60_000;
    for (let from = 0; from < noted; from += 1000)
      yield* record.note(
        Effect.forEach(
          Array.from({ length: 1000 }, (_, index) => from + index),
          (index) => logProblem(`command.number-${index}`, { error }),
          { discard: true },
        ),
      );
    const size = Array.from(stored.values()).reduce((sum, value) => sum + value.length, 0);
    expect(size).toBeLessThanOrEqual(5_000_000);
    expect(size).toBeGreaterThan(4_900_000);
    expect(record.entries().at(-1)?.operation).toBe(`command.number-${noted - 1}`);
    expect((yield* openRecord(storage)).entries()).toEqual(record.entries());
  }),
);

it.effect("Clear empties it for good, and it goes on recording", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const record = yield* openRecord(storage);
    yield* record.note(logOperation("command.one", unreachable));
    yield* record.clear;
    expect(record.entries()).toEqual([]);
    expect((yield* openRecord(storage)).entries()).toEqual([]);
    yield* record.note(logOperation("command.two", unreachable));
    expect((yield* openRecord(storage)).entries()).toMatchObject([{ operation: "command.two" }]);
  }),
);

it.effect("what couldn't be saved is saved with the next entry, and Clear says when it fails", () =>
  Effect.gen(function* () {
    const inner = yield* makePretendStorage;
    let full = false;
    const storage: StorageService = {
      read: inner.read,
      keys: inner.keys,
      write: (changes: ReadonlyArray<StorageChange>) =>
        Effect.suspend(() =>
          full ? Effect.fail(new StorageFailure({ reason: "full" })) : inner.write(changes),
        ),
    };
    const record = yield* openRecord(storage);
    full = true;
    yield* record.note(logOperation("command.one", unreachable));
    expect((yield* Effect.flip(record.clear)).reason).toBe("full");
    expect(record.entries()).toHaveLength(1);
    full = false;
    yield* record.note(logOperation("command.two", unreachable));
    expect((yield* openRecord(storage)).entries()).toMatchObject([
      { operation: "command.one" },
      { operation: "command.two" },
    ]);
  }),
);

it.effect("an app that closed while it was in use is noted at the next start", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const closings = (record: Effect.Success<ReturnType<typeof openRecord>>) =>
      record
        .entries()
        .filter(({ operation }) => operation === "app.closed-unexpectedly")
        .reduce((sum, { times }) => sum + times, 0);

    const state: ListeningState = {
      ...(yield* startCore.pipe(
        Effect.provideService(Player, (yield* makePretendPlayer).player),
      )).state.getState(),
      player: { ...idlePlayer, status: "playing" },
    };
    const listening = createStore(() => state);
    const crashed = yield* openRecord(storage);
    yield* crashed.setForeground(true);
    // Android may end an app that nobody uses.
    const ended = yield* openRecord(storage);
    expect(closings(ended)).toBe(1);
    yield* ended.setForeground(true);
    yield* ended.setForeground(false);

    const playing = yield* openRecord(storage);
    expect(closings(playing)).toBe(1);
    yield* Scope.provide(playing.followPlaying(listening), playing.app);
    yield* TestClock.adjust(0);
    const left = yield* openRecord(storage);
    expect(closings(left)).toBe(2);
    yield* left.setForeground(true);
    yield* Scope.provide(left.followPlaying(listening), left.app);
    yield* TestClock.adjust(0);
    // A browser says that the page goes, and after that hides it.
    yield* left.leave;
    yield* left.setForeground(false);

    const closed = yield* openRecord(storage);
    expect(closings(closed)).toBe(2);
    yield* closed.setForeground(true);
    yield* closed.close;
    expect(closings(yield* openRecord(storage))).toBe(2);
  }),
);

it.effect(
  "a failure that nothing in a command logged is recorded, and one that was only once",
  () =>
    Effect.gen(function* () {
      const record = yield* openRecord(yield* makePretendStorage);
      const failure = new SourceFailure({ reason: "refused" });
      yield* Effect.ignore(record.record(Effect.fail(failure)));
      yield* Effect.ignore(record.record(logOperation("command.known", unreachable)));
      yield* Effect.exit(record.record(Effect.interrupt));
      yield* TestClock.adjust(0);
      expect(record.entries().map(({ operation, reason }) => [operation, reason])).toEqual([
        ["command.unnamed", "refused"],
        ["command.known", "unreachable"],
      ]);
    }),
);

it.effect(
  "a record that can't be read for a while is neither replaced nor said to be cleared",
  () =>
    Effect.gen(function* () {
      const inner = yield* makePretendStorage;
      const first = yield* openRecord(inner);
      yield* first.note(logOperation("command.first", unreachable));
      yield* first.close;

      let refuses = true;
      const second = yield* openRecord({
        ...inner,
        read: (key) =>
          refuses && key.area === "diagnostics"
            ? Effect.fail(new StorageFailure({ reason: "unavailable" }))
            : inner.read(key),
      });
      yield* second.note(logOperation("command.second", unreachable));
      expect(second.entries().map(({ operation }) => operation)).toEqual(["command.second"]);
      expect(Exit.isFailure(yield* Effect.exit(second.clear))).toBe(true);
      refuses = false;
      yield* second.note(logOperation("command.third", unreachable));

      const operations = (yield* openRecord(inner)).entries().map(({ operation }) => operation);
      expect(operations).toEqual(["command.first", "command.second", "command.third"]);
    }),
);

const makeItem = (id: string) => ({
  id,
  medium: "music" as const,
  title: `Hidden ${id}`,
  durationSeconds: 60,
  gainDb: 0,
  speed: 1,
});

it.effect("a failure of what is loaded ahead names that, and not what plays", () =>
  Effect.gen(function* () {
    const record = yield* openRecord(yield* makePretendStorage);
    const { player } = yield* makePretendPlayer;
    const error = new PlayerFailure({
      reason: "media-missing",
      detail: Redacted.make("No Hidden next"),
      item: makeItem("next"),
    });
    yield* record.note(
      Effect.gen(function* () {
        const core = yield* startCore.pipe(
          Effect.provideService(Player, {
            ...player,
            observe: Effect.map(player.observe, (updates) =>
              Stream.merge(
                updates,
                Stream.fromEffect(
                  Effect.delay(Effect.succeed({ type: "failure" as const, error }), 10),
                ),
              ),
            ),
          }),
        );
        yield* Effect.ignore(
          core.commands.player.prepare([makeItem("current")], { index: 0, positionSeconds: 0 }),
        );
        yield* TestClock.adjust(10);
        yield* TestClock.adjust(0);
      }).pipe(Effect.scoped),
    );
    // Without a Source, the current one failed before.
    expect(record.entries().at(-1)).toMatchObject({
      operation: "player.failed",
      item: { kind: "track", id: "next" },
      detail: "No […]",
    });
  }),
);

const entry = (minute: number, operation: string, more: Partial<DiagnosticsEntry> = {}) => ({
  time: minute * 60_000,
  until: minute * 60_000,
  times: 1,
  operation,
  ...more,
});

it.effect("the recent problems group what is told alike, and tell what fails together once", () =>
  Effect.sync(() => {
    const item = { kind: "track", id: "track-1" };
    const played = { error: "PlayerFailure", reason: "media-missing" };
    const problems = recentProblems(
      [
        entry(0, "server.one"),
        entry(5, "server.two"),
        entry(5, "for.developers"),
        entry(30, "server.one"),
        entry(40, "player.failed", { ...played, item }),
        entry(40, "command.play", played),
        // Its Source was asked first, and named another reason.
        entry(50, "command.play", played),
        entry(50.15, "player.failed", { error: "PlayerFailure", reason: "connection", item }),
      ],
      ({ operation }) => (operation === "for.developers" ? undefined : operation.split(".")[0]),
    );
    expect(problems.map(({ from, until }) => [from / 60_000, until / 60_000])).toEqual([
      [50.15, 50.15],
      [40, 40],
      [30, 30],
      [0, 5],
    ]);
  }),
);

it.effect("no private detail of a playback error, a Source reply or a bug reaches the record", () =>
  Effect.gen(function* () {
    const stored: Array<string> = [];
    const inner = yield* makePretendStorage;
    const record = yield* openRecord(
      {
        read: inner.read,
        keys: inner.keys,
        write: (changes) => {
          for (const { value } of changes) if (value !== undefined) stored.push(value);
          return inner.write(changes);
        },
      },
      ["rosalind.private", "Rosalind", "Hidden Device"],
    );
    const messages = [
      "Failed to init decoder for https://rosalind.private/rest/stream?u=Rosalind&t=tokensecret&s=saltsecret&id=1",
      `Unable to resolve host "rosalind.private": No address associated with hostname`,
      "Failed to connect to unknown.private.example:4533",
      "Failed to connect to /192.168.7.77 (port 4533)",
      "Connection to [fd12:3456:789a::77]:4533 refused",
      "open failed: /music/Hidden Artist/Hidden Album: Part 1/Hidden Track.flac: ENOENT",
      String.raw`open failed: C:\Hidden Folder\Hidden Track.flac`,
      "Hidden Artist/Hidden Track.flac can't be decoded",
      "can't decode Hidden Track by Hidden Artist for ROSALIND on Hidden Device",
      `Unexpected token 'H', "Hidden "quoted" Note" is not valid JSON`,
      "Rejected ‘Hidden Note’",
      `Unexpected end of "Hidden Note that was cut`,
      "Couldn't read 'Hidden Note that was cut",
      "can't decode 01_Hidden_Track.ape",
      "can't decode Hidden Track.WV",
      "Unable to connect to other.hidden.example.org",
      "can't decode Hidden\u00a0 Track",
      "Rejected “Hidden Note” for someone@private.example",
      "apiKey=keysecret password: passsecret Authorization: Bearer bearersecret",
      "token 0f3a9b8c7d6e5f4a3b2c1d0e9f8a7b6c was rejected",
    ];
    for (const message of messages) {
      const { player } = yield* makePretendPlayer;
      yield* record.note(
        Effect.gen(function* () {
          const core = yield* startCore.pipe(
            Effect.provideService(Player, {
              ...player,
              prepare: (plan) =>
                player.prepare({
                  ...plan,
                  resolve: () => Effect.fail(playerFailure("unsupported-media", message)),
                }),
            }),
            Effect.provideService(MusicSource, { resolveTrack: () => unreachable }),
          );
          yield* Effect.ignore(
            core.commands.player.prepare(
              [
                {
                  id: "track-1",
                  medium: "music",
                  title: "Hidden Track",
                  secondLine: "Hidden Artist",
                  durationSeconds: 60,
                  gainDb: 0,
                  speed: 1,
                },
              ],
              { index: 0, positionSeconds: 0 },
            ),
          );
          yield* TestClock.adjust(0);
        }).pipe(Effect.scoped),
      );
      yield* record.note(logOperation("command.bug", Effect.die(new Error(message))));
    }
    const bug = `Cannot read properties of undefined (reading 'length')`;
    yield* record.note(logOperation("command.bug", Effect.die(new TypeError(bug))));
    const written =
      stored.join("\n") +
      record
        .entries()
        .map((each) => describeEntry(each))
        .join("\n");
    expect(written).toContain("track-1");
    expect(written).toContain("unsupported-media");
    expect(written).toContain("TypeError");
    expect(written).toContain("Cannot read properties of undefined (reading […])");
    expect(written).toContain("Failed to init decoder for");
    expect(written).not.toMatch(
      /hidden|rosalind|private|secret|192\.168|fd12|0f3a9b|\.flac|quoted|someone/iu,
    );
  }),
);
