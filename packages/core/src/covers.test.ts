import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import * as Redacted from "effect/Redacted";

import * as TestClock from "effect/testing/TestClock";

import { type CoverStore, CoverUnavailable, makeCovers, makePretendCovers } from "./covers.ts";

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
    const covers = yield* makeCovers("music", resolve);
    yield* covers.open(Effect.succeed(kept));
    expect(covers.shown("one")).toBeUndefined();
    const address = yield* covers.load("one");
    expect(covers.shown("one")).toBe(address);
    yield* covers.load("one");

    // After a restart.
    const again = yield* makeCovers("music", resolve);
    yield* again.open(Effect.succeed(kept));
    expect(yield* again.load("one")).toBe(address);
    expect(asked).toEqual(["one"]);
  }),
);

it.effect("a cover is tried again until it arrives, even if the server never answers", () =>
  Effect.gen(function* () {
    const { resolve } = makeAddresses();
    const kept = yield* makePretendCovers;
    let tries = 0;
    const covers = yield* makeCovers("music", resolve);
    yield* covers.open(
      Effect.succeed({
        ...kept,
        keep: (id, address) => {
          tries += 1;
          if (tries === 1) return Effect.fail(new CoverUnavailable());
          return tries === 2 ? Effect.never : kept.keep(id, address);
        },
      }),
    );
    const loading = yield* Effect.forkChild(covers.load("one"));
    yield* TestClock.adjust("1 minute");
    expect(yield* Fiber.join(loading)).toBe(covers.shown("one"));
    expect(tries).toBe(3);
  }),
);

it.effect("a cover of the last account isn't shown for the next one", () =>
  Effect.gen(function* () {
    const { resolve } = makeAddresses();
    const network = yield* Latch.make();
    const covers = yield* makeCovers("music", (id) => Effect.tap(resolve(id), () => network.await));
    yield* covers.open(makePretendCovers);
    yield* Effect.forkChild(covers.load("one"), { startImmediately: true });
    yield* covers.open(makePretendCovers);
    yield* network.open;
    yield* TestClock.adjust("100 millis");
    expect(covers.shown("one")).toBeUndefined();
  }),
);

it.effect("only a few are fetched at a time, and one scrolled past before its turn never is", () =>
  Effect.gen(function* () {
    const { asked, resolve } = makeAddresses();
    const network = yield* Latch.make();
    const covers = yield* makeCovers("music", (id) => Effect.tap(resolve(id), () => network.await));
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
    const covers = yield* makeCovers("music", resolve, 2);
    yield* covers.open(Effect.succeed(store));
    const first = yield* covers.load("one");
    const second = yield* covers.load("two");
    covers.shown("one");
    yield* covers.load("three");
    expect(released).toEqual([second]);
    expect(covers.shown("one")).toBe(first);
  }),
);
