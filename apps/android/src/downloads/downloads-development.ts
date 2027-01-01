import type { DownloadFailure } from "@soundfold/core";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Redacted from "effect/Redacted";
import * as Scope from "effect/Scope";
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

type Kept = {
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
let kept: Kept = file.exists
  ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Only this file writes it.
    (JSON.parse(file.textSync()) as Kept)
  : { server: "", bytes: 0, seconds: 0, total: 0, finished: 0, log: [] };

function keep(change: Partial<Kept>) {
  kept = { ...kept, ...change };
  file.writeSync(JSON.stringify(kept));
}

/** Lines reach the server once there is a connection. */
const log = (text: string) =>
  Effect.promise(async () => {
    keep({ log: [...kept.log, `${new Date().toISOString()} ${text}`] });
    const lines = kept.log;
    const reply = await deviceFetch(`${kept.server}/log`, {
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is for a server.
      method: "POST",
      body: lines.join("\n"),
    }).catch(() => undefined);
    if (reply?.ok) keep({ log: kept.log.slice(lines.length) });
  });

const scope = Scope.makeUnsafe();

const running = Effect.runPromise(
  Effect.gen(function* () {
    const downloader = yield* makeAndroidDownloader;
    const moving = yield* FiberHandle.make<void, DownloadFailure>();

    const moveNext = Effect.gen(function* () {
      const { finished, total, server, bytes, seconds } = kept;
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
      keep({ finished: finished + 1 });
    });
    const moveAll = Effect.gen(function* () {
      while (kept.finished < kept.total) {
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
      kept.finished < kept.total
        ? Effect.andThen(FiberHandle.clear(moving), FiberHandle.run(moving, moveAll))
        : Effect.void,
    );

    const events = yield* downloader.observe;
    yield* events.pipe(
      Stream.filter((event) => event.type === "running"),
      Stream.runForEach(() => Effect.andThen(Effect.forkIn(log("running"), scope), moveNow)),
      Effect.forkScoped,
    );
    yield* Effect.forkScoped(log("started"));
    yield* moveNow;
    return { moveNow };
  }).pipe(Scope.provide(scope)),
);

TaskManager.defineTask(CHECK, async () => {
  const { moveNow } = await running;
  keep({ total: kept.total + 1 });
  await Effect.runPromise(Effect.andThen(log("check"), moveNow));
  return BackgroundTask.BackgroundTaskResult.Success;
});

export const startDevelopmentDownloads = (request: DownloadsRequest) =>
  Effect.gen(function* () {
    if (request.run === undefined || request.run === kept.run) return;
    const { moveNow } = yield* Effect.promise(() => running);
    keep({
      run: request.run,
      server: request.server ?? kept.server,
      bytes: Number(request.bytes ?? 1_000_000),
      seconds: Number(request.seconds ?? 0),
      finished: 0,
      total: Number(request.files ?? 0),
    });
    yield* log(`asked: ${String(kept.total)}`);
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
  `${String(kept.finished)} of ${String(kept.total)}\n${kept.log.join("\n")}`;
