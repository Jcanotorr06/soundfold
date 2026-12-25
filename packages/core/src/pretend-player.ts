import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import {
  idlePlayer,
  PlayerFailure,
  type PlaybackPlan,
  type PlayerEvent,
  type PlayerService,
  type PlayerSnapshot,
  type RemoteCommand,
} from "./player.ts";

/** A silent Player. The fixture driver stands in for audio output and the headset. */
export const makePretendPlayer = Effect.gen(function* () {
  const events = yield* PubSub.unbounded<PlayerEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  const lock = yield* Semaphore.make(1);
  let plan: PlaybackPlan | undefined;
  let state = idlePlayer;
  let speed = 1;

  function publish(next: PlayerSnapshot) {
    return Effect.suspend(() => {
      state = next;
      return Effect.asVoid(PubSub.publish(events, { type: "state", state }));
    });
  }

  const invalidPosition = Effect.fail(new PlayerFailure({ reason: "invalid-position" }));

  const load = Effect.fnUntraced(function* (
    next: PlaybackPlan,
    index: number,
    positionSeconds: number,
    status: "paused" | "playing",
  ) {
    const item = next.items[index];
    if (
      !item ||
      !Number.isFinite(positionSeconds) ||
      positionSeconds < 0 ||
      positionSeconds > item.durationSeconds
    ) {
      return yield* invalidPosition;
    }
    yield* next.resolve(item);
    plan = next;
    speed = item.speed;
    yield* publish({ status, index, item, positionSeconds, seekingLimited: false });
  });

  const advance = Effect.fnUntraced(function* (seconds: number) {
    if (!plan) return;
    while (state.status === "playing" && state.item) {
      const remaining = seconds * speed;
      const toEnd = state.item.durationSeconds - state.positionSeconds;
      if (remaining < toEnd) {
        yield* publish({ ...state, positionSeconds: state.positionSeconds + remaining });
        return;
      }
      const index = state.index + 1;
      if (index === plan.items.length) {
        yield* publish({ ...state, status: "ended", positionSeconds: state.item.durationSeconds });
        return;
      }
      const elapsed = toEnd / speed;
      const result = yield* Effect.result(load(plan, index, 0, "playing"));
      if (Result.isFailure(result)) {
        yield* publish({ ...state, status: "failed", positionSeconds: state.item.durationSeconds });
        yield* PubSub.publish(events, { type: "failure", error: result.failure });
        return;
      }
      seconds -= elapsed;
    }
  });

  const player: PlayerService = {
    prepare: (next) =>
      lock.withPermit(load(next, next.start.index, next.start.positionSeconds, "paused")),
    updateUpcoming: (items) =>
      lock.withPermit(
        Effect.suspend(() => {
          if (!plan) return invalidPosition;
          plan = { ...plan, items: [...plan.items.slice(0, state.index + 1), ...items] };
          return Effect.void;
        }),
      ),
    play: lock.withPermit(
      Effect.suspend(() => {
        if (!plan) return invalidPosition;
        if (state.status === "ended")
          return load(plan, plan.start.index, plan.start.positionSeconds, "playing");
        if (state.status === "failed") return load(plan, state.index + 1, 0, "playing");
        return state.status === "playing" ? Effect.void : publish({ ...state, status: "playing" });
      }),
    ),
    pause: lock.withPermit(
      Effect.suspend(() =>
        state.status === "playing" ? publish({ ...state, status: "paused" }) : Effect.void,
      ),
    ),
    seek: (positionSeconds) =>
      lock.withPermit(
        Effect.suspend(() =>
          !state.item ||
          !Number.isFinite(positionSeconds) ||
          positionSeconds < 0 ||
          positionSeconds > state.item.durationSeconds
            ? invalidPosition
            : publish({
                ...state,
                positionSeconds,
                status: state.status === "ended" ? "paused" : state.status,
              }),
        ),
      ),
    skipTo: (index) =>
      lock.withPermit(
        Effect.suspend(() =>
          plan
            ? load(plan, index, 0, state.status === "playing" ? "playing" : "paused")
            : invalidPosition,
        ),
      ),
    setSpeed: (value) =>
      lock.withPermit(
        Effect.suspend(() =>
          Number.isFinite(value) && value > 0
            ? Effect.sync(() => {
                speed = value;
              })
            : invalidPosition,
        ),
      ),
    // A silent player has no audible output to attenuate.
    setVolume: (volume) => (volume >= 0 && volume <= 1 ? Effect.void : invalidPosition),
    snapshot: Effect.sync(() => state),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  };
  return {
    player,
    advance: (seconds: number) => lock.withPermit(advance(seconds)),
    press: (command: RemoteCommand) =>
      Effect.asVoid(PubSub.publish(events, { type: "remote", command })),
  };
});
