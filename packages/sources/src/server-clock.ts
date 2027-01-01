import type { NetworkService } from "@soundfold/core";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

/** A reply says its time in whole seconds, so on average it was sent half a second later. */
const HALF_SECOND = 500;

/** Compares the server's clock with this device's on every reply that says when it was sent. */
export function followServerClock(network: NetworkService) {
  let ahead: number | undefined;
  return {
    network: {
      ...network,
      fetch: (request) =>
        Effect.tap(network.fetch(request), ({ sentAt }) =>
          sentAt === undefined
            ? Effect.void
            : Effect.map(Clock.currentTimeMillis, (now) => {
                ahead = sentAt + HALF_SECOND - now;
              }),
        ),
    } satisfies NetworkService,
    clockAhead: Effect.sync(() => ahead),
  };
}
