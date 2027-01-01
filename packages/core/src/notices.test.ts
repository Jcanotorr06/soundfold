import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { makeNotices } from "./notices.ts";

const skipped = (title: string) =>
  ({ type: "track-skipped", cause: `track:${title}`, title }) as const;

it.effect("one cause gives one notice until it has cleared and come back", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice;
    yield* notices.show(skipped("Halogen"));
    const first = shown();
    expect(first).toMatchObject({ title: "Halogen" });
    yield* notices.show(skipped("Halogen"));
    expect(shown()).toBe(first);

    yield* notices.dismiss(first?.id ?? 0);
    expect(shown()).toBeUndefined();
    yield* notices.show(skipped("Halogen"));
    expect(shown()).toBeUndefined();

    yield* notices.clear("track:Halogen");
    yield* notices.show(skipped("Halogen"));
    expect(shown()).toMatchObject({ title: "Halogen" });
    yield* notices.clear("track:Halogen");
    expect(shown()).toBeUndefined();
  }),
);

it.effect("several things that were damaged give one notice, which goes at once", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice;
    yield* notices.show({ type: "places-damaged" });
    expect(shown()?.type).toBe("places-damaged");
    yield* notices.show({ type: "favourites-damaged" });
    yield* notices.show({ type: "plays-damaged", cause: "plays-damaged" });
    expect(shown()?.type).toBe("saved-data-damaged");
    // Its Source was disconnected.
    yield* notices.clear("favourites-damaged");
    yield* notices.clear("plays-damaged");
    expect(shown()?.type).toBe("places-damaged");
    yield* notices.show({ type: "up-next-damaged" });
    yield* notices.dismiss(shown()?.id ?? 0);
    expect(shown()).toBeUndefined();
  }),
);

const replaced = (action = Effect.void) => ({ type: "queue-replaced", action }) as const;

it.effect("a failure waits until a running Undo has finished", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice?.type;
    yield* notices.show(replaced());
    yield* notices.show(skipped("Halogen"));
    yield* TestClock.adjust("9 seconds");
    expect(shown()).toBe("queue-replaced");
    yield* TestClock.adjust("1 second");
    expect(shown()).toBe("track-skipped");
    // A failure has no time limit.
    yield* TestClock.adjust("1 hour");
    expect(shown()).toBe("track-skipped");
  }),
);

it.effect("holding a notice stops its time limit, and letting go carries on", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice?.type;
    yield* notices.show(replaced());
    yield* TestClock.adjust("6 seconds");
    yield* notices.hold("pointer", true);
    yield* notices.hold("focus", true);
    yield* TestClock.adjust("1 hour");
    yield* notices.hold("pointer", false);
    yield* TestClock.adjust("1 hour");
    expect(shown()).toBe("queue-replaced");
    yield* notices.hold("focus", false);
    yield* TestClock.adjust("3 seconds");
    expect(shown()).toBe("queue-replaced");
    yield* TestClock.adjust("1 second");
    expect(shown()).toBeUndefined();
  }),
);

it.effect("replacing the Queue again offers the newer Undo, for its own 10 seconds", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const undone: Array<string> = [];
    const undo = (name: string) => replaced(Effect.sync(() => void undone.push(name)));
    yield* notices.show(undo("first"));
    const first = notices.state.getState().notice;
    yield* TestClock.adjust("8 seconds");
    yield* notices.show(undo("second"));
    yield* TestClock.adjust("8 seconds");
    // A press that was meant for a notice that has just gone does nothing.
    yield* notices.act(first?.id ?? 0);
    expect(undone).toEqual([]);
    yield* notices.act(notices.state.getState().notice?.id ?? 0);
    expect(undone).toEqual(["second"]);
    expect(notices.state.getState().notice).toBeUndefined();
  }),
);

it.effect("a failed Undo can say so at once", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    yield* notices.show(replaced(notices.show(skipped("Halogen"))));
    yield* notices.act(notices.state.getState().notice?.id ?? 0);
    expect(notices.state.getState().notice).toMatchObject({ type: "track-skipped" });
  }),
);

const moved = (device: string) => ({ type: "continued", device, action: Effect.void }) as const;

it.effect("the way back returns after a newer failure is dismissed", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice;
    yield* notices.show(moved("Pixel 9"));
    yield* notices.show(moved("Firefox"));
    yield* notices.show(skipped("Halogen"));
    expect(shown()).toMatchObject({ type: "track-skipped" });
    yield* notices.dismiss(shown()?.id ?? 0);
    expect(shown()).toMatchObject({ device: "Firefox" });
    yield* notices.dismiss(shown()?.id ?? 0);
    expect(shown()).toBeUndefined();
  }),
);

it.effect("a notice that has focus or the pointer isn't swapped for another", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice?.type;
    yield* notices.show(moved("Firefox"));
    yield* notices.hold("focus", true);
    yield* notices.show(skipped("Halogen"));
    expect(shown()).toBe("continued");
    yield* notices.hold("focus", false);
    expect(shown()).toBe("track-skipped");
  }),
);

it.effect("with a screen reader on, an Undo stays but doesn't keep a failure waiting", () =>
  Effect.gen(function* () {
    const notices = yield* makeNotices;
    const shown = () => notices.state.getState().notice;
    yield* notices.hold("screen-reader", true);
    yield* notices.show(replaced());
    yield* TestClock.adjust("1 hour");
    expect(shown()?.type).toBe("queue-replaced");
    yield* notices.show(skipped("Halogen"));
    expect(shown()?.type).toBe("track-skipped");
    yield* notices.dismiss(shown()?.id ?? 0);
    expect(shown()?.type).toBe("queue-replaced");
  }),
);
