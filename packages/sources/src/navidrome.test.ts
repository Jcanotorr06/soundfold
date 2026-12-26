import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { expect } from "vite-plus/test";
import { makeNavidrome } from "./index.ts";

it.effect("rejects an older Navidrome before sending any credentials", () =>
  Effect.gen(function* () {
    const requests: Array<string> = [];
    const source = yield* makeNavidrome({
      fetch: (request) =>
        Effect.sync(() => {
          requests.push(request.method);
          return {
            status: 200,
            body: {
              "subsonic-response": {
                status: "ok",
                type: "navidrome",
                serverVersion: "0.64.0 (fixture)",
              },
            },
          };
        }),
    });
    const result = yield* Effect.flip(
      source.signIn(
        "https://music.example",
        { kind: "api-key", key: Redacted.make("fixture-key") },
        () => Effect.void,
      ),
    );
    expect(result.reason).toBe("unsupported-version");
    expect(requests).toEqual(["GET"]);
  }),
);
