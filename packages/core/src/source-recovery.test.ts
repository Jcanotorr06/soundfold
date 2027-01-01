import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import { makeRefresh } from "./source-recovery.ts";

const setUp = () => {
  const read: Array<string> = [];
  const reads = (what: string) => Effect.sync(() => void read.push(what));
  const refresh = makeRefresh(
    { checkAll: Effect.andThen(reads("music"), Effect.sleep(1000)), refreshEdits: reads("edits") },
    { checkAll: Effect.andThen(reads("spoken"), Effect.sleep(2000)), refresh: reads("progress") },
    {
      retryQueue: reads("queue"),
      lookElsewhere: reads("elsewhere"),
      bookmarks: undefined,
      upNext: undefined,
      commands: { booksAndShows: { retryProgress: reads("places") } },
    } as unknown as Parameters<typeof makeRefresh>[2],
  );
  return { read, refresh };
};

it.effect("refreshing one Source reads all of it, and leaves the other alone", () =>
  Effect.gen(function* () {
    const { read, refresh } = setUp();
    yield* Effect.forkChild(refresh("music"));
    yield* TestClock.adjust(1000);
    expect([...read].sort()).toEqual(["edits", "elsewhere", "music", "queue"]);
  }),
);

it.effect("refreshing everything asks both at once, and ends with the slower one", () =>
  Effect.gen(function* () {
    const { read, refresh } = setUp();
    const refreshing = yield* Effect.forkChild(refresh());
    yield* TestClock.adjust(1);
    expect(read).toEqual(expect.arrayContaining(["music", "spoken", "progress", "places"]));
    yield* TestClock.adjust(1500);
    expect(refreshing.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust(1000);
    expect(refreshing.pollUnsafe()).toBeDefined();
  }),
);
