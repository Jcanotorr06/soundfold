import { expect, it } from "@effect/vitest";
import type { NetworkService } from "@soundfold/core";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";

import { makeAudiobookshelf } from "./index.ts";

// The renewal itself is tested against the real server, in tools/source-fixtures.

// {"iat":0,"exp":3600}
const tokens = (name: string) => ({
  username: "ann",
  accessToken: `${name}.eyJpYXQiOjAsImV4cCI6MzYwMH0=.signature`,
  refreshToken: `${name}-refresh`,
});

it.effect("says when a session that is being renewed was saved", () =>
  Effect.gen(function* () {
    const renewal = yield* Deferred.make<void>();
    const network: NetworkService = {
      fetch: ({ url, headers }) =>
        Effect.gen(function* () {
          const address = Redacted.value(url);
          if (address.endsWith("/status"))
            return { status: 200, body: { app: "audiobookshelf", serverVersion: "3.0.1" } };
          if (address.endsWith("/login")) return { status: 200, body: { user: tokens("first") } };
          if (address.endsWith("/auth/refresh")) {
            yield* Deferred.await(renewal);
            return { status: 200, body: { user: tokens("second") } };
          }
          const sent = JSON.stringify(headers && Redacted.value(headers));
          return sent.includes("second")
            ? { status: 200, body: { mediaProgress: [] } }
            : { status: 401, body: {} };
        }),
    };
    const source = yield* makeAudiobookshelf(network);
    const saved: Array<string> = [];
    yield* source.signIn(
      "https://books.test",
      { kind: "password", username: "ann", password: Redacted.make("secret") },
      (session) => Effect.sync(() => void saved.push(Redacted.value(session))),
    );
    yield* source.sessionSaved;

    yield* Effect.forkChild(source.readAllProgress);
    yield* TestClock.adjust("1 second");
    const waiting = yield* Effect.forkChild(source.sessionSaved);
    yield* TestClock.adjust("1 second");
    expect(waiting.pollUnsafe()).toBeUndefined();
    expect(saved).toHaveLength(1);

    yield* Deferred.succeed(renewal, undefined);
    yield* TestClock.adjust("1 second");
    expect(waiting.pollUnsafe()).toBeDefined();
    expect(saved.at(-1)).toContain("second-refresh");
  }),
);
