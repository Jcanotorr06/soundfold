import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as Redacted from "effect/Redacted";

import { type CoverStore, makeCovers, makePretendCovers } from "./covers.ts";
import { SourceFailure } from "./sources.ts";

/** A Source that puts something new in every address, as a password sign-in does. */
function makeAddresses() {
  const asked: Array<string> = [];
  const resolve = (id: string) =>
    Effect.sync(() => {
      asked.push(id);
      return Redacted.make(`fixture://${id}?salt=${asked.length}`);
    });
  return { asked, resolve };
}

it.effect("a cover is fetched once and kept by its ID, whatever its address", () =>
  Effect.gen(function* () {
    const { asked, resolve } = makeAddresses();
    const kept = yield* makePretendCovers;
    const covers = yield* makeCovers(resolve);
    yield* covers.open(Effect.succeed(kept));
    expect(covers.shown("one")).toBeUndefined();
    const address = yield* covers.load("one");
    expect(covers.shown("one")).toBe(address);
    yield* covers.load("one");

    // After a restart.
    const again = yield* makeCovers(resolve);
    yield* again.open(Effect.succeed(kept));
    expect(yield* again.load("one")).toBe(address);
    expect(asked).toEqual(["one"]);
  }),
);

it.effect("a cover that failed can be tried again", () =>
  Effect.gen(function* () {
    let online = false;
    const covers = yield* makeCovers((id) =>
      online
        ? Effect.succeed(Redacted.make(`fixture://${id}`))
        : Effect.fail(new SourceFailure({ reason: "unreachable" })),
    );
    yield* covers.open(makePretendCovers);
    yield* Effect.flip(covers.load("one"));
    online = true;
    yield* covers.load("one");
    expect(covers.shown("one")).toBeDefined();
  }),
);

it.effect("only a few are fetched at a time, and one scrolled past before its turn never is", () =>
  Effect.gen(function* () {
    const { asked, resolve } = makeAddresses();
    const network = yield* Latch.make();
    const covers = yield* makeCovers((id) => Effect.tap(resolve(id), () => network.await));
    yield* covers.open(makePretendCovers);
    const ids = Array.from({ length: 20 }, (_, index) => String(index));
    const loads = yield* Effect.forEach(ids, (id) =>
      Effect.forkChild(covers.load(id), { startImmediately: true }),
    );
    yield* Effect.yieldNow;
    expect(asked).toHaveLength(6);
    const last = loads.at(-1);
    if (last) last.interruptUnsafe();
    yield* network.open;
    yield* Effect.forEach(ids.slice(0, -1), (id) => covers.load(id));
    expect(asked).not.toContain("19");
  }),
);

it.effect("the covers seen longest ago are let go", () =>
  Effect.gen(function* () {
    const released: Array<string> = [];
    const { resolve } = makeAddresses();
    const store: CoverStore = {
      ...(yield* makePretendCovers),
      release: (address) => released.push(address),
    };
    const covers = yield* makeCovers(resolve, 2);
    yield* covers.open(Effect.succeed(store));
    const first = yield* covers.load("one");
    const second = yield* covers.load("two");
    covers.shown("one");
    yield* covers.load("three");
    expect(released).toEqual([second]);
    expect(covers.shown("one")).toBe(first);
  }),
);
