import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";

import { currentItem, type ListeningState } from "./listening.ts";

/** How long to leave it after a change couldn't be saved. */
const UNSAVED_WAIT = "1 minute";

/** The ID of what the player still needs the file of. */
export const itemInUse = (state: ListeningState) => {
  const { status } = state.player;
  return status === "idle" || status === "ended" || status === "failed"
    ? undefined
    : currentItem(state)?.id;
};

/** Looks now and after every change, one look at a time. */
export const lookAgain = Effect.fnUntraced(function* (
  subscribe: (changed: () => void) => ReadonlyArray<() => void>,
  /** Gives whether all that it changed could be saved. */
  look: Effect.Effect<boolean>,
) {
  const changes = yield* Queue.sliding<void>(1);
  const changed = () => void Queue.offerUnsafe(changes, undefined);
  yield* Effect.acquireRelease(
    Effect.sync(() => subscribe(changed)),
    (stops) => Effect.sync(() => stops.forEach((stop) => stop())),
  );
  changed();
  yield* Effect.forkScoped(
    Effect.forever(
      Effect.gen(function* () {
        yield* Queue.take(changes);
        if (yield* look) return;
        yield* Effect.sleep(UNSAVED_WAIT);
        changed();
      }),
    ),
  );
});
