import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import {
  idlePlayer,
  isSleepItem,
  PlayerFailure,
  type PlaybackPlan,
  type PlayerEvent,
  type PlayerService,
  type PlayerSnapshot,
  type Repeat,
  type RemoteCommand,
  type SleepTimer,
} from "./player.ts";

/** A silent Player. The fixture driver stands in for audio output and the headset. */
export const makePretendPlayer = Effect.gen(function* () {
  const events = yield* PubSub.unbounded<PlayerEvent>();
  yield* Effect.addFinalizer(() => PubSub.shutdown(events));
  /** Counts loads, because a newer one takes over from one that is still waiting. */
  let loads = 0;
  let plan: PlaybackPlan | undefined;
  let state = idlePlayer;
  let repeat: Repeat = "off";
  let positionRevision = 0;
  const sleeping = yield* FiberHandle.make<void, never>();
  let sleepTimer: SleepTimer | undefined;

  const announceSleep = (timer: SleepTimer | undefined) =>
    Effect.sync(() => {
      sleepTimer = timer;
      PubSub.publishUnsafe(events, { type: "sleep-timer", timer });
    });
  const stopForSleep = (positionSeconds: number) =>
    Effect.andThen(
      publish({ ...state, status: "paused", positionSeconds, sleepPaused: true }),
      announceSleep(undefined),
    );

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
    isJoin = false,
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
    if (
      sleepTimer &&
      sleepTimer.kind !== "time" &&
      (!isSleepItem(sleepTimer.item, item) || positionSeconds >= sleepTimer.positionSeconds)
    )
      yield* announceSleep(undefined);
    const turn = ++loads;
    // What was set for an item stays while it loads again.
    const speed = next === plan && index === state.index ? state.speed : item.speed;
    plan = next;
    // Shown before it can be heard, and it can be played meanwhile.
    yield* publish({
      status,
      index,
      item,
      positionSeconds,
      seekingLimited: false,
      speed,
      positionRevision: isJoin ? positionRevision : ++positionRevision,
    });
    yield* next.resolve(item).pipe(
      Effect.tapError(
        Effect.fnUntraced(function* (error) {
          if (turn !== loads) return;
          yield* publish({ ...state, status: "failed" });
          yield* PubSub.publish(events, { type: "failure", error });
        }),
      ),
    );
  });

  const advance = Effect.fnUntraced(function* (seconds: number) {
    if (!plan) return;
    while (state.status === "playing" && state.item) {
      const { speed } = state;
      const remaining = seconds * speed;
      const toEnd = state.item.durationSeconds - state.positionSeconds;
      if (
        sleepTimer &&
        sleepTimer.kind !== "time" &&
        isSleepItem(sleepTimer.item, state.item) &&
        remaining >= sleepTimer.positionSeconds - state.positionSeconds
      )
        return yield* stopForSleep(sleepTimer.positionSeconds);
      if (remaining < toEnd) {
        yield* publish({ ...state, positionSeconds: state.positionSeconds + remaining });
        return;
      }
      const next = repeat === "track" ? state.index : state.index + 1;
      const index = repeat === "queue" ? next % plan.items.length : next;
      if (index === plan.items.length) {
        yield* publish({ ...state, status: "ended", positionSeconds: state.item.durationSeconds });
        return;
      }
      yield* publish({ ...state, positionSeconds: state.item.durationSeconds });
      const elapsed = toEnd / speed;
      yield* Effect.ignore(load(plan, index, 0, "playing", true));
      seconds -= elapsed;
    }
  });

  const player: PlayerService = {
    capabilities: [],
    prepare: (next) => load(next, next.start.index, next.start.positionSeconds, "paused"),
    changeList: (items, index) =>
      Effect.suspend(() => {
        const item = items[index];
        if (!plan || !item) return invalidPosition;
        plan = { ...plan, items, start: { index: 0, positionSeconds: 0 } };
        return publish({ ...state, index, item });
      }),
    setRepeat: (value) =>
      Effect.sync(() => {
        repeat = value;
      }),
    play: Effect.suspend(() => {
      if (!plan) return invalidPosition;
      if (state.status === "ended")
        return load(plan, plan.start.index, plan.start.positionSeconds, "playing");
      if (state.status === "failed")
        return load(plan, state.index, state.positionSeconds, "playing");
      return state.status === "playing"
        ? Effect.void
        : publish({ ...state, status: "playing", sleepPaused: false });
    }),
    pause: Effect.suspend(() =>
      state.status === "playing" ? publish({ ...state, status: "paused" }) : Effect.void,
    ),
    unload: Effect.suspend(() => {
      loads += 1;
      plan = undefined;
      return Effect.andThen(
        sleepTimer ? player.setSleepTimer(undefined) : Effect.void,
        publish(idlePlayer),
      );
    }),
    seek: (positionSeconds) =>
      Effect.suspend(() =>
        !state.item ||
        !Number.isFinite(positionSeconds) ||
        positionSeconds < 0 ||
        positionSeconds > state.item.durationSeconds
          ? invalidPosition
          : Effect.andThen(
              sleepTimer &&
                sleepTimer.kind !== "time" &&
                positionSeconds >= sleepTimer.positionSeconds
                ? announceSleep(undefined)
                : Effect.void,
              publish({
                ...state,
                positionRevision: ++positionRevision,
                positionSeconds,
                status: state.status === "ended" ? "paused" : state.status,
                sleepPaused: false,
              }),
            ),
      ),
    skipTo: (index) =>
      Effect.suspend(() =>
        plan
          ? load(plan, index, 0, state.status === "playing" ? "playing" : "paused")
          : invalidPosition,
      ),
    setSpeed: (value) =>
      Effect.suspend(() =>
        Number.isFinite(value) && value > 0 ? publish({ ...state, speed: value }) : invalidPosition,
      ),
    // A silent player has no audible output to attenuate.
    setVolume: (volume) => (volume >= 0 && volume <= 1 ? Effect.void : invalidPosition),
    setSleepTimer: Effect.fnUntraced(function* (timer) {
      yield* FiberHandle.clear(sleeping);
      yield* announceSleep(timer);
      if (timer?.kind !== "time") return;
      yield* FiberHandle.run(
        sleeping,
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          yield* Effect.sleep(Math.max(0, timer.deadline - now));
          if (state.status === "playing" || state.status === "reconnecting")
            yield* stopForSleep(state.positionSeconds);
          else yield* announceSleep(undefined);
        }),
      );
    }),
    snapshot: Effect.sync(() => state),
    observe: Effect.map(PubSub.subscribe(events), Stream.fromSubscription),
  };
  return {
    player,
    advance,
    /** Gives up, as after a lost connection. It can be about an item that is loaded ahead. */
    fail: (reason: PlayerFailure["reason"], index = state.index) =>
      Effect.gen(function* () {
        const item = index === state.index ? undefined : plan?.items[index];
        const error = new PlayerFailure({ reason, ...(item && { item }) });
        yield* publish({ ...state, status: "failed" });
        yield* PubSub.publish(events, { type: "failure", error });
      }),
    press: (command: RemoteCommand) =>
      Effect.asVoid(PubSub.publish(events, { type: "remote", command })),
  };
});
