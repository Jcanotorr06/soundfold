import {
  type AudioCapabilities,
  logOperation,
  type PlayerEvent,
  PlayerFailure,
  type PlayerService,
  sourceKindOf,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as FiberSet from "effect/FiberSet";
import * as PubSub from "effect/PubSub";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";

import { openMediaControls } from "./media-controls.ts";
import { startWebEngine } from "./web-engine.ts";

/** Each with the name that browsers know it by. */
const TYPES = [
  { contentType: "audio/flac", codec: "flac", type: "audio/flac" },
  { contentType: "audio/mpeg", codec: "mp3", type: "audio/mpeg" },
  { contentType: "audio/mp4", codec: "aac", type: "audio/mp4;codecs=mp4a.40.2" },
  { contentType: "audio/mp4", codec: "alac", type: "audio/mp4;codecs=alac" },
  { contentType: "audio/ogg", codec: "opus", type: "audio/ogg;codecs=opus" },
  { contentType: "audio/ogg", codec: "vorbis", type: "audio/ogg;codecs=vorbis" },
  { contentType: "audio/wav", codec: "pcm", type: "audio/wav;codecs=1" },
];

/** What this browser can play as it is. A Source converts anything else. */
function browserCapabilities(): AudioCapabilities {
  const element = new Audio();
  return TYPES.filter(({ type }) => element.canPlayType(type) !== "").map(
    ({ contentType, codec }) => ({ contentType, codec }),
  );
}

/** Runs a command. Anything it throws but a PlayerFailure is a mistake of our own. */
const command = (work: () => Promise<void> | void) =>
  Effect.promise(async () => {
    try {
      await work();
      return undefined;
    } catch (error) {
      if (error instanceof PlayerFailure) return error;
      throw error;
    }
  }).pipe(Effect.flatMap((error) => (error ? Effect.fail(error) : Effect.void)));

/** Plays music, Books and Episodes in the browser. */
export const makeWebPlayer = Effect.gen(function* () {
  const events = yield* PubSub.unbounded<PlayerEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  const run = yield* FiberSet.makeRuntimePromise();
  const send = (event: PlayerEvent) => PubSub.publishUnsafe(events, event);

  const controls = yield* Effect.acquireRelease(
    Effect.sync(() => openMediaControls((pressed) => send({ type: "remote", command: pressed }))),
    ({ close }) => Effect.sync(close),
  );
  const engine = yield* Effect.acquireRelease(
    Effect.sync(() =>
      startWebEngine(
        (event) => {
          if (event.type === "state") controls.show(event.state);
          send(event);
        },
        (request, item) => {
          const waiting = command(async () => {
            await request;
          });
          // One that was stopped leaves no entry. The engine handles every error itself.
          void run(
            logOperation("server.audio", waiting).pipe(
              Effect.annotateLogs(item ? { source: sourceKindOf(item.medium) } : {}),
              Effect.exit,
            ),
          );
        },
      ),
    ),
    ({ close }) => Effect.sync(close),
  );

  return {
    capabilities: browserCapabilities(),
    prepare: (plan) =>
      command(() =>
        engine.prepare({
          ...plan,
          resolve: async (item, signal) => {
            const result = await run(Effect.result(plan.resolve(item)), { signal });
            if (Result.isFailure(result)) throw result.failure;
            return result.success;
          },
        }),
      ),
    changeList: (items, index) => command(() => engine.changeList(items, index)),
    setRepeat: (repeat) => command(() => engine.setRepeat(repeat)),
    play: command(engine.play),
    pause: command(engine.pause),
    unload: command(engine.unload),
    seek: (positionSeconds) => command(() => engine.seek(positionSeconds)),
    skipTo: (index) => command(() => engine.skipTo(index)),
    setSpeed: (speed) => command(() => engine.setSpeed(speed)),
    setVolume: (volume) => command(() => engine.setVolume(volume)),
    setSleepTimer: (timer) => command(() => engine.setSleepTimer(timer)),
    snapshot: Effect.sync(engine.snapshot),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  } satisfies PlayerService;
});
