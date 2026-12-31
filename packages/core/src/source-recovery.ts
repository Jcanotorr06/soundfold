import * as Effect from "effect/Effect";
import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { RunningCore } from "./core.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { SourceConnections } from "./source-connection.ts";

/** Wakes the waiting work of the Source that retried or recovered. */
export const followSourceRetries = Effect.fnUntraced(function* (
  sources: SourceConnections,
  music: RunningMusicLibrary,
  spoken: Effect.Success<ReturnType<typeof startBooksAndShows>>,
  core: RunningCore,
) {
  yield* sources.music.followRetries(
    Effect.all([music.retryLibrary, music.refreshEdits, core.retryQueue, core.lookElsewhere], {
      discard: true,
    }),
  );
  yield* sources["books-and-shows"].followRetries(
    Effect.all(
      [
        spoken.retryLibraries,
        spoken.refresh,
        core.bookmarks?.refresh ?? Effect.void,
        core.upNext?.refresh ?? Effect.void,
        core.commands.booksAndShows.retryProgress,
        core.lookElsewhere,
      ],
      { discard: true },
    ),
  );
});
