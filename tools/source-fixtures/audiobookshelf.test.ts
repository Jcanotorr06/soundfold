import { it } from "@effect/vitest";
import {
  checkSourceConnection,
  makeFetchNetwork,
  NetworkFailure,
  makePretendSecureStorage,
  startSourceConnection,
} from "@soundfold/core";
import { makeAudiobookshelf } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { expect } from "vite-plus/test";

const address = "http://127.0.0.1:14378";
const credentials = {
  kind: "password",
  username: "fixture",
  password: Redacted.make("soundfold-test"),
} as const;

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

fixture("Audiobookshelf satisfies the shared Source connection checks", () =>
  Effect.gen(function* () {
    const source = yield* makeAudiobookshelf(network);
    const session = yield* checkSourceConnection({ source, signIn: [address, credentials] });
    expect(source.accountName(session)).toBe("fixture");
  }),
);

fixture("recovers a rotating Audiobookshelf session after a lost refresh response", () =>
  Effect.gen(function* () {
    // Reject the old access token through the real API without waiting for its expiry.
    let expiredAccess: string | undefined;
    let rotations = 0;
    let loseResponse = true;
    const withExpiry = {
      fetch: (request: Parameters<typeof network.fetch>[0]) =>
        Effect.gen(function* () {
          const path = new URL(Redacted.value(request.url)).pathname;
          if (path === "/auth/refresh") {
            rotations += 1;
            const reply = yield* network.fetch(request);
            if (loseResponse) {
              expect(reply.status).toBe(200);
              return yield* new NetworkFailure({ reason: "unreachable" });
            }
            return reply;
          }
          if (path !== "/api/authorize" || !request.headers) return yield* network.fetch(request);
          const headers = Redacted.value(request.headers);
          expiredAccess ??= headers.Authorization;
          return yield* network.fetch(
            headers.Authorization === expiredAccess
              ? { ...request, headers: Redacted.make({ Authorization: "Bearer expired" }) }
              : request,
          );
        }),
    };

    const device = yield* makePretendSecureStorage;
    const boot = Effect.gen(function* () {
      const source = yield* makeAudiobookshelf(withExpiry);
      const connection = yield* startSourceConnection(
        "books-and-shows",
        source,
        (url) => new URL(url),
        { device },
      );
      return { source, connection };
    });

    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source, connection } = yield* boot;
        yield* connection.signIn(address, credentials, address);
        expect((yield* Effect.flip(source.checkReachability)).reason).toBe("unreachable");
        expect(yield* source.signInState).toBe("signed-in");
      }),
    );
    const savedBefore = yield* device.read("books-and-shows");
    if (!savedBefore) return yield* Effect.die("The original session was not saved");
    expect(Redacted.value(savedBefore)).not.toContain("soundfold-test");

    loseResponse = false;
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source, connection } = yield* boot;
        expect(connection.state.getState().source).toEqual({ address, username: "fixture" });
        yield* Effect.all([source.checkReachability, source.checkReachability], {
          concurrency: "unbounded",
        });
      }),
    );
    const savedAfter = yield* device.read("books-and-shows");
    if (!savedAfter) return yield* Effect.die("The rotated session was not saved");
    expect(Redacted.value(savedAfter)).not.toBe(Redacted.value(savedBefore));
    expect(Redacted.value(savedAfter)).not.toContain("soundfold-test");
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { source } = yield* boot;
        yield* source.checkReachability;
      }),
    );
    expect(rotations).toBe(2);
  }),
);
