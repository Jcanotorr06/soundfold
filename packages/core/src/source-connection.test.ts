import { expect, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import { makePretendStorage } from "./pretend-storage.ts";
import { startSourceConnection } from "./source-connection.ts";
import { SourceFailure, type SourceAccountConnection } from "./sources.ts";

it.effect("a brief Source failure stays quiet and a longer one clears on recovery", () =>
  Effect.gen(function* () {
    const storage = yield* makePretendStorage;
    const credential = Redacted.make("pretend");
    let failed = false;
    let stalled = false;
    const attempts: Array<number> = [];
    const source: SourceAccountConnection = {
      signIn: (_address, _credentials, save) =>
        Effect.as(save(credential), credential).pipe(
          Effect.mapError(() => new SourceFailure({ reason: "credential-storage" })),
        ),
      restore: () => Effect.void,
      signInState: Effect.succeed("signed-in"),
      checkReachability: Effect.gen(function* () {
        attempts.push(yield* Clock.currentTimeMillis);
        if (stalled) return yield* Effect.never;
        if (failed) return yield* new SourceFailure({ reason: "unreachable" });
      }),
      disconnect: Effect.void,
      accountName: () => "listener",
    };
    const start = startSourceConnection(
      "music",
      source,
      (href) => ({ href, protocol: "https:", hostname: "music.test", username: "", password: "" }),
      { local: storage },
    );
    yield* Effect.scoped(
      Effect.gen(function* () {
        const connection = yield* start;
        yield* connection.signIn("https://music.test", { kind: "api-key", key: credential });
        const connected = connection.state.getState().source;

        failed = true;
        yield* connection.retry;
        expect(connection.state.getState().reachability?.checking).toBe(true);
        yield* TestClock.adjust("9 seconds");
        expect(connection.state.getState().reachability).toMatchObject({
          failure: "unreachable",
          showInLibrary: false,
          checking: false,
        });

        yield* TestClock.adjust("1 second");
        expect(connection.state.getState().reachability?.showInLibrary).toBe(true);
        expect(connection.state.getState().source).toBe(connected);
        expect(attempts).toHaveLength(4);
        const [first, second, third, fourth] = attempts;
        expect((third ?? 0) - (second ?? 0)).toBeGreaterThan((second ?? 0) - (first ?? 0));
        expect((fourth ?? 0) - (third ?? 0)).toBeGreaterThan((third ?? 0) - (second ?? 0));

        failed = false;
        yield* connection.retry;
        yield* TestClock.adjust(0);
        expect(connection.state.getState().reachability).toMatchObject({
          lastReached: 10_000,
          failure: undefined,
          showInLibrary: false,
        });
        stalled = true;
        yield* connection.retry;
        yield* TestClock.adjust("1 second");
        expect(attempts.at(-1)).toBe(10_000);
        stalled = false;
        yield* connection.checkAgain;
        yield* TestClock.adjust(0);
        expect(connection.state.getState().reachability?.lastReached).toBe(11_000);
      }),
    );

    const reopened = yield* start;
    expect(reopened.state.getState().reachability?.lastReached).toBe(11_000);
  }).pipe(Effect.scoped),
);

it.effect("an address without a scheme is HTTPS, and plain HTTP still has to be confirmed", () =>
  Effect.gen(function* () {
    const credential = Redacted.make("pretend");
    const reached: Array<string> = [];
    const source: SourceAccountConnection = {
      signIn: (address) => {
        reached.push(address);
        return Effect.fail(new SourceFailure({ reason: "unreachable" }));
      },
      restore: () => Effect.void,
      signInState: Effect.succeed("signed-out"),
      checkReachability: Effect.void,
      disconnect: Effect.void,
      accountName: () => "listener",
    };
    const connection = yield* startSourceConnection(
      "music",
      source,
      (href) => ({
        href,
        protocol: href.slice(0, href.indexOf("/")).toLowerCase(),
        hostname: "music.test",
        username: "",
        password: "",
      }),
      { local: yield* makePretendStorage },
    );
    const reasonFor = (address: string) =>
      connection.signIn(address, { kind: "api-key", key: credential }).pipe(
        Effect.flip,
        Effect.map(({ reason }) => reason),
      );

    expect(yield* reasonFor(" music.test/navidrome ")).toBe("unreachable");
    expect(yield* reasonFor("music.test:4533")).toBe("unreachable");
    expect(yield* reasonFor("http://music.test")).toBe("http-confirmation-required");
    expect(yield* reasonFor("http:music.test")).toBe("invalid-address");
    expect(yield* reasonFor("ftp://music.test")).toBe("invalid-address");
    expect(reached).toEqual(["https://music.test/navidrome", "https://music.test:4533"]);
  }).pipe(Effect.scoped),
);
