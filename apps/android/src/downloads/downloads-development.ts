import type { DownloadFailure } from "@soundfold/core";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as BackgroundTask from "expo-background-task";
import { File, Paths } from "expo-file-system";
import * as TaskManager from "expo-task-manager";

import { deviceFetch } from "../sources/device-fetch.ts";
import { askToShowDownloads, makeAndroidDownloader } from "./android-downloader.ts";
import { downloadsModule } from "./downloads-module.ts";

// Moves made-up files from tools/download-server.ts, to see what Android allows while the screen is locked and
// after the app was closed. docs/measuring.md#downloads-in-the-background says how to start it. It isn't part
// of the app.

export type DownloadsRequest = {
  readonly server?: string;
  readonly files?: string;
  readonly bytes?: string;
  /** How long the server takes over each file. */
  readonly seconds?: string;
  /** Minutes between checks. Each one adds a file. 0 turns them off. */
  readonly check?: string;
  /** Something new each time. Android can hand over an old link again. */
  readonly run?: string;
};

/** What outlives a start of the app. */
type Saved = {
  readonly run?: string | undefined;
  readonly server: string;
  readonly bytes: number;
  readonly seconds: number;
  readonly total: number;
  readonly finished: number;
  /** Lines that the server hasn't seen yet. */
  readonly log: ReadonlyArray<string>;
};

const CHECK = "downloads-development-check";
const RETRY = Duration.seconds(10);

const file = new File(Paths.document, "downloads-development.json");
let saved: Saved = file.exists
  ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only this file writes it.
    (JSON.parse(file.textSync()) as Saved)
  : { server: "", bytes: 0, seconds: 0, total: 0, finished: 0, log: [] };

function save(change: Partial<Saved>) {
  saved = { ...saved, ...change };
  file.writeSync(JSON.stringify(saved));
}

/** Lines reach the server once there is a connection. */
const log = (text: string) =>
  Effect.promise(async () => {
    save({ log: [...saved.log, `${new Date().toISOString()} ${text}`] });
    const lines = saved.log;
    const reply = await deviceFetch(`${saved.server}/log`, {
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is for a server.
      method: "POST",
      body: lines.join("\n"),
    }).catch(() => undefined);
    if (reply?.ok) save({ log: saved.log.slice(lines.length) });
  });

type Moves = {
  readonly moveNow: Effect.Effect<void>;
  /** Each check hands over what to call once it is over. */
  readonly checks: Queue.Queue<() => void>;
  readonly scope: Scope.Scope;
};
let setMoves: (moves: Moves) => void = () => {};
const moves = new Promise<Moves>((resolve) => (setMoves = resolve));

/** Never ends. The startup file runs it. */
export const moveDevelopmentFiles = Effect.scoped(
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const downloader = yield* makeAndroidDownloader;
    const moving = yield* FiberHandle.make<void, DownloadFailure>();

    const moveNext = Effect.gen(function* () {
      const { finished, total, server, bytes, seconds } = saved;
      const key = `development-${String(finished)}`;
      yield* downloader.keepRunning({ finished, total, overCellular: false });
      yield* downloader.transfer(key, {
        url: Redacted.make(
          `${server}/file/${key}?bytes=${String(bytes)}&seconds=${String(seconds)}`,
        ),
        durationSeconds: seconds,
      });
      const moved = new File(downloadsModule().address(key)).info({ md5: true });
      yield* log(`finished ${key} ${String(moved.size)} ${moved.md5 ?? ""}`);
      yield* downloader.remove(key);
      save({ finished: finished + 1 });
    });
    const moveAll = Effect.gen(function* () {
      while (saved.finished < saved.total) {
        yield* moveNext.pipe(
          Effect.catch(({ reason }) =>
            Effect.andThen(log(`failed: ${reason}`), Effect.sleep(RETRY)),
          ),
        );
      }
      yield* log("done");
      yield* downloader.keepRunning(undefined);
    });
    /** Also ends a wait before the next attempt. */
    const moveNow = Effect.suspend(() =>
      saved.finished < saved.total
        ? Effect.andThen(FiberHandle.clear(moving), FiberHandle.run(moving, moveAll))
        : Effect.void,
    );

    const events = yield* downloader.observe;
    yield* events.pipe(
      Stream.filter((event) => event.type === "running"),
      Stream.runForEach(() => Effect.andThen(Effect.forkIn(log("running"), scope), moveNow)),
      Effect.forkScoped,
    );
    const checks = yield* Queue.unbounded<() => void>();
    yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const done = yield* Queue.take(checks);
          save({ total: saved.total + 1 });
          yield* log("check");
          yield* moveNow;
          done();
        }),
      ),
    );
    yield* Effect.forkScoped(log("started"));
    yield* moveNow;
    setMoves({ moveNow, checks, scope });
    return yield* Effect.never;
  }),
);

TaskManager.defineTask(CHECK, async () => {
  const { checks } = await moves;
  await new Promise<void>((done) => Queue.offerUnsafe(checks, done));
  return BackgroundTask.BackgroundTaskResult.Success;
});

export const startDevelopmentDownloads = (request: DownloadsRequest) =>
  Effect.gen(function* () {
    if (request.run === undefined || request.run === saved.run) return;
    const { moveNow, scope } = yield* Effect.promise(() => moves);
    save({
      run: request.run,
      server: request.server ?? saved.server,
      bytes: Number(request.bytes ?? 1_000_000),
      seconds: Number(request.seconds ?? 0),
      finished: 0,
      total: Number(request.files ?? 0),
    });
    yield* log(`asked: ${String(saved.total)}`);
    const minutes = Number(request.check ?? 0);
    yield* Effect.promise(async () => {
      await BackgroundTask.unregisterTaskAsync(CHECK);
      if (minutes > 0) {
        await BackgroundTask.registerTaskAsync(CHECK, { minimumInterval: minutes });
      }
    });
    // The transfer doesn't wait for the answer.
    yield* Effect.forkIn(askToShowDownloads, scope);
    yield* moveNow;
  });

export const developmentDownloads = () =>
  `${String(saved.finished)} of ${String(saved.total)}\n${saved.log.join("\n")}`;
