import * as Effect from "effect/Effect";
import { silenceLimits } from "./player.ts";
import { type SourceEffect, SourceFailure } from "./sources.ts";

/**
 * What is wrong with a Source, if anything is. Only a check with the account can tell, because Navidrome
 * answers a request for audio in the same way when the file is gone and when the sign-in is rejected.
 * Whatever it answers instead, the file isn't to blame.
 */
export const askSource = (
  source: { readonly checkReachability?: SourceEffect<void> } | undefined,
): Effect.Effect<SourceFailure | undefined> =>
  (source?.checkReachability ?? Effect.void).pipe(
    Effect.timeoutOrElse({
      duration: silenceLimits.server,
      orElse: () => Effect.fail(new SourceFailure({ reason: "unreachable" })),
    }),
    Effect.as(undefined),
    Effect.catch((failure) => Effect.succeed(failure)),
  );
