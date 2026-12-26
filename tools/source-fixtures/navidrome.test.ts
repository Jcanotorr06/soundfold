import { it } from "@effect/vitest";
import {
  checkSourceConnection,
  makeFetchNetwork,
  makePretendStorage,
  startSourceConnection,
  type SourceSignIn,
} from "@soundfold/core";
import { makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { expect } from "vite-plus/test";

import { navidromeFixtureKey } from "./navidrome-fixture-key.ts";

const address = "http://127.0.0.1:14533";
const network = makeFetchNetwork(
  (url, options) => {
    const controller = new AbortController();
    return {
      response: fetch(url, { ...options, signal: controller.signal }),
      cancel: () => controller.abort(),
    };
  },
  () => "unreachable",
);

const fixture = it.effect.skipIf(process.env.SOUNDFOLD_SOURCE_FIXTURES !== "1");
const password = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("soundfold-test"),
} satisfies SourceSignIn;
const signIns = [
  password,
  { kind: "api-key", key: Redacted.make(navidromeFixtureKey) },
] satisfies ReadonlyArray<SourceSignIn>;

for (const credentials of signIns) {
  fixture(`Navidrome satisfies the Music Source connection checks with ${credentials.kind}`, () =>
    Effect.gen(function* () {
      const source = yield* makeNavidrome(network);
      const session = yield* checkSourceConnection({ source, signIn: [address, credentials] });
      expect(source.accountName(session)).toBe("fixture");
    }),
  );
}

fixture(
  "requires confirmation for the exact address and remembers only the account in the browser",
  () =>
    Effect.gen(function* () {
      const storage = yield* makePretendStorage;
      const sent: Array<string> = [];
      const start = Effect.gen(function* () {
        const source = yield* makeNavidrome({
          fetch: (request) =>
            Effect.sync(() => {
              sent.push(request.method);
            }).pipe(Effect.andThen(network.fetch(request))),
        });
        return yield* startSourceConnection("music", source, (url) => new URL(url), {
          local: storage,
        });
      });
      const credentials = signIns[0];
      if (!credentials) return yield* Effect.die("Missing fixture credentials");
      yield* Effect.scoped(
        Effect.gen(function* () {
          const running = yield* start;
          const error = yield* Effect.flip(running.signIn(address, password, address + "/other"));
          expect(error.reason).toBe("http-confirmation-required");
          expect(sent).toEqual([]);
          yield* running.signIn(address, password, address);
          expect(running.state.getState().source).toEqual({ address, username: "fixture" });
        }),
      );
      yield* Effect.scoped(
        Effect.gen(function* () {
          const running = yield* start;
          expect(running.state.getState().source).toBeUndefined();
          expect(running.state.getState().remembered).toEqual({ address, username: "fixture" });
        }),
      );
      expect(yield* storage.read({ area: "settings", key: "navidrome" })).toBe(
        JSON.stringify({ address, username: "fixture" }),
      );
    }),
);

fixture("uses a fresh salt when a listener retries a rejected password", () =>
  Effect.gen(function* () {
    const salts: Array<string | null> = [];
    const source = yield* makeNavidrome({
      fetch: (request) =>
        Effect.sync(() => {
          if (request.body) salts.push(new URLSearchParams(Redacted.value(request.body)).get("s"));
        }).pipe(Effect.andThen(network.fetch(request))),
    });
    const incorrect = Redacted.make("fixture-incorrect-password");
    const rejected = yield* Effect.flip(
      source.signIn(address, { ...password, password: incorrect }, () => Effect.void),
    );
    expect(rejected.reason).toBe("sign-in-required");
    expect(JSON.stringify(rejected)).not.toContain(Redacted.value(incorrect));
    yield* source.signIn(address, password, () => Effect.void);
    expect(salts).toHaveLength(2);
    expect(salts[0]).toMatch(/^[0-9a-f]{32}$/u);
    expect(salts[1]).toMatch(/^[0-9a-f]{32}$/u);
    expect(salts[0]).not.toBe(salts[1]);
  }),
);
