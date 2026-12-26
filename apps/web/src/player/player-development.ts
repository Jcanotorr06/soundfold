import {
  makePretendServer,
  MusicSource,
  type MusicSourceService,
  Player,
  startCore,
} from "@soundfold/core";
import * as Effect from "effect/Effect";

import { makeWebPlayer } from "./web-player.ts";

/**
 * A core that plays real music from Navidrome, for the page at /player-development. A made-up server
 * stands in for what Navidrome's Source can't do yet, such as the shared Queue.
 */
export const startPlayerDevelopment = Effect.fnUntraced(function* (
  navidrome: Pick<MusicSourceService, "resolveTrack">,
) {
  const server = yield* makePretendServer;
  const player = yield* makeWebPlayer;
  const core = yield* startCore.pipe(
    Effect.provideService(Player, player),
    Effect.provideService(MusicSource, { ...server.music(), ...navidrome }),
  );
  return { core, setVolume: player.setVolume };
});

export type PlayerDevelopment = Effect.Success<ReturnType<typeof startPlayerDevelopment>>;
