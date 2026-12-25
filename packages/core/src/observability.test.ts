import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as Redacted from "effect/Redacted";
import * as References from "effect/References";
import { startCore } from "./core.ts";
import {
  Network,
  NetworkFailure,
  requestServer,
  type NetworkRequest,
  type NetworkService,
} from "./network.ts";
import { Player } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { MusicSource } from "./sources.ts";

it.effect("command and server logs carry named spans without printable credentials", () => {
  const messages: string[] = [];
  const logger = Logger.make((entry) => {
    messages.push(Logger.formatJson.log(entry));
  });
  return Effect.gen(function* () {
    const privateValue = Redacted.make("fixture-do-not-print");
    yield* Effect.logDebug(privateValue, { authorization: privateValue });
    const server = yield* makePretendServer;
    const music = server.music();
    const { player } = yield* makePretendPlayer;
    const core = yield* startCore.pipe(
      Effect.provideService(Player, player),
      Effect.provideService(MusicSource, music),
    );
    const request: NetworkRequest = { url: privateValue, method: "GET" };
    const network: NetworkService = {
      fetch: () => Effect.fail(new NetworkFailure({ reason: "offline" })),
    };
    const fetchFailure = yield* Effect.flip(
      requestServer("fixture.fetch", request).pipe(Effect.provideService(Network, network)),
    );
    expect(fetchFailure.reason).toBe("offline");
    yield* Effect.result(
      music.signIn("fixture://private-address", { kind: "api-key", key: privateValue }),
    );
    yield* Effect.result(core.commands.music.readQueue);

    const output = messages.join("\n");
    expect(output).toContain("command.music.read-queue");
    expect(output).toContain("server.music.read-queue");
    expect(output).toContain("server.music.sign-in");
    expect(output).toContain("server.fixture.fetch");
    expect(output).toContain("<redacted>");
    expect(output).not.toContain("fixture-do-not-print");
    expect(output).not.toContain("private-address");
  }).pipe(
    Effect.provideService(Logger.CurrentLoggers, new Set([logger])),
    Effect.provideService(References.MinimumLogLevel, "Debug"),
  );
});
