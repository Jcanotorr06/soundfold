import * as Effect from "effect/Effect";
import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { RunningCore } from "./core.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { SourceConnections } from "./source-connection.ts";
import type { SourceKind } from "./storage.ts";

const sideBySide = { concurrency: "unbounded", discard: true } as const;

/** What an app can have read again of each Source, apart from the lists of its library. */
const otherReadsOf = (
  music: Pick<RunningMusicLibrary, "refreshEdits">,
  spoken: Pick<Effect.Success<ReturnType<typeof startBooksAndShows>>, "refresh">,
  core: Pick<RunningCore, "bookmarks" | "upNext" | "commands" | "lookElsewhere" | "retryQueue">,
) => ({
  music: [music.refreshEdits, core.retryQueue, core.lookElsewhere],
  "books-and-shows": [
    spoken.refresh,
    core.bookmarks?.refresh ?? Effect.void,
    core.upNext?.refresh ?? Effect.void,
    core.commands.booksAndShows.retryProgress,
    core.lookElsewhere,
  ],
});

/** Wakes the waiting work of the Source that retried or recovered. */
export const followSourceRetries = Effect.fnUntraced(function* (
  sources: SourceConnections,
  music: RunningMusicLibrary,
  spoken: Effect.Success<ReturnType<typeof startBooksAndShows>>,
  core: RunningCore,
) {
  const others = otherReadsOf(music, spoken, core);
  yield* sources.music.followRetries(
    Effect.all([music.retryLibrary, ...others.music], { discard: true }),
  );
  yield* sources["books-and-shows"].followRetries(
    Effect.all([spoken.retryLibraries, ...others["books-and-shows"]], { discard: true }),
  );
});

/**
 * What pulling down and the refresh button do: reads everything of one Source again, or of both, and ends
 * once the lists were read or that failed. A failure is shown where the others of that Source are.
 */
export function makeRefresh(
  music: Pick<RunningMusicLibrary, "checkAll" | "refreshEdits">,
  spoken: Pick<Effect.Success<ReturnType<typeof startBooksAndShows>>, "checkAll" | "refresh">,
  core: Parameters<typeof otherReadsOf>[2],
) {
  const others = otherReadsOf(music, spoken, core);
  const parts = {
    music: Effect.all([music.checkAll, ...others.music], sideBySide),
    "books-and-shows": Effect.all([spoken.checkAll, ...others["books-and-shows"]], sideBySide),
  };
  return (kind?: SourceKind): Effect.Effect<void> =>
    kind ? parts[kind] : Effect.all([parts.music, parts["books-and-shows"]], sideBySide);
}
