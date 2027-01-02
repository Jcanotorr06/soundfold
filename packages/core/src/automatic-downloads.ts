import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import type { StoreApi } from "zustand/vanilla";

import { progressId } from "./book-views.ts";
import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { RunningDownloads } from "./downloads.ts";
import { isPlaying, type ListeningState } from "./listening.ts";
import { itemInUse, lookAgain } from "./look-again.ts";
import { logProblem } from "./observability.ts";
import {
  accountsOf,
  isSameAccount,
  type RunningSourceConnection,
  type SourceDetails,
} from "./source-connection.ts";

/** Android stops a check after 10 minutes. */
const LONGEST_CHECK = "4 minutes";

/** Waits until something is so. */
const until = (isSo: () => boolean, subscribe: (changed: () => void) => () => void) =>
  Effect.callback<void>((resume) => {
    const look = () => {
      if (isSo()) resume(Effect.void);
    };
    const stop = subscribe(look);
    look();
    return Effect.sync(stop);
  });

/** Whether the phone holds a Place in it that the listener can still resume from. */
const isRecoverable = ({ recoverable }: ListeningState, id: string) =>
  recoverable.has(progressId({ kind: "episode", id }));

/**
 * Downloads the new Episodes of the Shows where the listener turned that on, and removes each one once it
 * was heard. It looks again whenever the library, the Downloads or the player has changed. While the app is
 * closed, the system starts checks for new ones.
 * docs/downloads.md
 */
export const startAutomaticDownloads = Effect.fnUntraced(function* (
  {
    automatic,
    canKeep,
    hasAllowedNetwork,
    kept,
    opened,
    progress,
    subscribe,
    unfinished,
  }: RunningDownloads,
  {
    books,
    shows,
    isOpenFor,
    checkShows,
  }: Pick<
    Effect.Success<ReturnType<typeof startBooksAndShows>>,
    "books" | "shows" | "isOpenFor" | "checkShows"
  >,
  listening: Pick<StoreApi<ListeningState>, "getState" | "subscribe">,
  connection: Pick<RunningSourceConnection, "state" | "sessionSaved">,
  /** Has the system start `checkNewEpisodes` from time to time, or no longer. */
  planChecks: (isWanted: boolean) => Effect.Effect<void>,
) {
  let hasPlayed = false;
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
      if (id === itemInUse(now) || isRecoverable(now, id)) continue;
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

  /** A check looks too, and waits for what the library's changes began. */
  const looking = yield* Semaphore.make(1);

  let isPlanned: boolean | undefined;
  const plan = Effect.suspend(() => {
    const isWanted = automatic.isAnyOn();
    if (isWanted === undefined || isWanted === isPlanned) return Effect.void;
    isPlanned = isWanted;
    return planChecks(isWanted);
  });

  yield* lookAgain(
    (changed) => [
      // Progress comes with the Books.
      books.state.subscribe(changed),
      shows.state.subscribe(changed),
      subscribe(changed),
      listening.subscribe((now, before) => {
        hasPlayed ||= isPlaying(now);
        const isSame =
          itemInUse(now) === itemInUse(before) &&
          now.isLooking === before.isLooking &&
          now.recoverable === before.recoverable;
        if (!isSame) changed();
      }),
    ],
    Effect.andThen(plan, looking.withPermit(look)),
  );

  const checkFor = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* until(
      () => isOpenFor(owner),
      (again) => shows.state.subscribe(again),
    );
    if (!(yield* hasAllowedNetwork)) return;
    yield* checkShows(owner, automatic.showIds());
    yield* until(
      () => !listening.getState().isLooking,
      (again) => listening.subscribe(again),
    );
    yield* looking.withPermit(look);
  });

  /** Whether any Download goes on by itself. The system starts the app for one that waits for a network. */
  const isMoving = () =>
    unfinished().some((item) => {
      const { state, waitsFor } = progress(item) ?? { state: "failed" };
      return state !== "failed" && (waitsFor === undefined || waitsFor === "source");
    });

  return {
    /**
     * Waits until the system can end the app without a loss. Once something was played, that is never,
     * because a headset can go on with it.
     */
    untilUnused: Effect.andThen(
      opened,
      until(
        () => !hasPlayed && !isMoving(),
        (again) => {
          const stops = [subscribe(again), listening.subscribe(again)];
          return () => stops.forEach((stop) => stop());
        },
      ),
    ),
    /**
     * Looks for new Episodes of the chosen Shows while the app is closed. It ends once their Downloads are
     * asked for, and `untilUnused` waits for them. A failure is only noted, because the next check tries again.
     */
    checkNewEpisodes: Effect.gen(function* () {
      yield* opened;
      const owner = kept["books-and-shows"].owner();
      // A rejected sign-in is left for the app to report.
      if (!owner || !automatic.isAnyOn() || !connection.state.getState().source) return;
      const hasLeft = accountsOf(connection.state).pipe(
        Stream.filter((account) => !account || !isSameAccount(account, owner)),
        Stream.runHead,
      );
      yield* Effect.raceFirst(checkFor(owner), hasLeft);
    }).pipe(
      Effect.timeout(LONGEST_CHECK),
      Effect.catch((error) =>
        // The library has noted any other.
        Cause.isTimeoutError(error)
          ? logProblem("command.library.check-new-episodes", { error })
          : Effect.void,
      ),
      Effect.andThen(connection.sessionSaved),
    ),
  };
});
