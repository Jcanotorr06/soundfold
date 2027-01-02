import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import type { StoreApi } from "zustand/vanilla";

import { progressId } from "./book-views.ts";
import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { RunningDownloads } from "./downloads.ts";
import type { ListeningState } from "./listening.ts";

/** How long to leave it after a change couldn't be saved. */
const UNSAVED_WAIT = "1 minute";

/** The Episode that the player still needs the file of. */
const episodeInUse = ({ episode, player: { status } }: ListeningState) =>
  status === "idle" || status === "ended" || status === "failed" ? undefined : episode?.id;

/** Whether the phone holds a Place in it that the listener can still resume from. */
const isRecoverable = ({ recoverable }: ListeningState, id: string) =>
  recoverable.has(progressId({ kind: "episode", id }));

/**
 * Downloads the new Episodes of the Shows where the listener turned that on, and removes each one once it
 * was heard. It looks again whenever the library, the Downloads or the player has changed.
 * docs/downloads.md
 */
export const startAutomaticDownloads = Effect.fnUntraced(function* (
  { automatic, canKeep, kept, subscribe }: RunningDownloads,
  {
    books,
    shows,
    isOpenFor,
  }: Pick<Effect.Success<ReturnType<typeof startBooksAndShows>>, "books" | "shows" | "isOpenFor">,
  listening: Pick<StoreApi<ListeningState>, "getState" | "subscribe">,
) {
  const changes = yield* Queue.sliding<void>(1);
  const changed = () => void Queue.offerUnsafe(changes, undefined);
  yield* Effect.acquireRelease(
    Effect.sync(() => [
      // Progress comes with the Books.
      books.state.subscribe(changed),
      shows.state.subscribe(changed),
      subscribe(changed),
      listening.subscribe((now, before) => {
        const isSame =
          episodeInUse(now) === episodeInUse(before) &&
          now.isLooking === before.isLooking &&
          now.recoverable === before.recoverable;
        if (!isSame) changed();
      }),
    ]),
    (stops) => Effect.sync(() => stops.forEach((stop) => stop())),
  );

  /** Gives whether all of it could be saved. */
  const look = Effect.gen(function* () {
    const owner = kept["books-and-shows"].owner();
    // Another account can have heard the same Episodes.
    if (!owner || !isOpenFor(owner)) return true;
    // Until then, the Places on this device aren't known.
    if (listening.getState().isLooking) return true;
    let isSaved = true;
    for (const id of automatic.episodeIds()) {
      const { durationSeconds = 0 } = shows.episode(id) ?? {};
      const now = listening.getState();
      if (id === episodeInUse(now) || isRecoverable(now, id)) continue;
      if (!shows.isFinished({ id, durationSeconds })) continue;
      if (!(yield* automatic.removeFinished(id))) isSaved = false;
    }
    const now = yield* Clock.currentTimeMillis;
    const held = automatic.showIds().flatMap((id) => shows.show(id)?.episodes ?? []);
    for (const episode of held) {
      if (!automatic.isDue(episode, now) || shows.isFinished(episode) || !canKeep(episode))
        continue;
      if (!(yield* automatic.add(episode, now))) isSaved = false;
    }
    return isSaved;
  });

  changed();
  yield* Effect.forkScoped(
    Effect.forever(
      Effect.gen(function* () {
        yield* Queue.take(changes);
        if (yield* look) return;
        yield* Effect.sleep(UNSAVED_WAIT);
        changed();
      }),
    ),
  );
});
