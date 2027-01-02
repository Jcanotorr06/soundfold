import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import type { StoreApi } from "zustand/vanilla";

import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { Download } from "./download-files.ts";
import type { RunningDownloads } from "./downloads.ts";
import { currentItem, type ListeningState } from "./listening.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { SourceDetails } from "./source-connection.ts";

/** How long to leave it after a change couldn't be saved. */
const UNSAVED_WAIT = "1 minute";

/** What the player still needs the file of. */
const itemInUse = (state: ListeningState) => {
  const { status } = state.player;
  return status === "idle" || status === "ended" || status === "failed"
    ? undefined
    : currentItem(state)?.id;
};

type Stays = (download: Download) => ReadonlyArray<Download>;

/**
 * Removes the Downloads of what the server has confirmed to be gone, once it no longer plays. It looks again
 * whenever a library, the Downloads or the player has changed. What it finds doesn't depend on having seen
 * something leave, so an app that was killed carries on at the next start.
 * docs/downloads.md
 */
export const followGoneDownloads = Effect.fnUntraced(function* (
  { kept, subscribe }: Pick<RunningDownloads, "kept" | "subscribe">,
  {
    music,
    books,
    shows,
  }: {
    readonly music: Pick<RunningMusicLibrary, "goneFrom" | "isPlaylistGone" | "playlist" | "state">;
  } & Pick<Effect.Success<ReturnType<typeof startBooksAndShows>>, "books" | "shows">,
  listening: Pick<StoreApi<ListeningState>, "getState" | "subscribe">,
) {
  const changes = yield* Queue.sliding<void>(1);
  const changed = () => void Queue.offerUnsafe(changes, undefined);
  yield* Effect.acquireRelease(
    Effect.sync(() => [
      music.state.subscribe(changed),
      books.state.subscribe(changed),
      shows.state.subscribe(changed),
      subscribe(changed),
      listening.subscribe((now, before) => {
        const isSame = itemInUse(now) === itemInUse(before) && now.isLooking === before.isLooking;
        if (!isSame) changed();
      }),
    ]),
    (stops) => Effect.sync(() => stops.forEach((stop) => stop())),
  );
  const isInUse = (id: string) => itemInUse(listening.getState()) === id;

  /** What the server said of playlists that it doesn't list, so that it isn't asked again and again. */
  let answers = new Map<string, boolean>();
  let answeredFor: SourceDetails | undefined;

  const findGonePlaylists = Effect.fnUntraced(function* (owner: SourceDetails) {
    if (answeredFor !== owner) answers = new Map();
    answeredFor = owner;
    for (const { kind, id } of kept.music.all()) {
      if (kind !== "playlist" || music.playlist(id) || answers.has(id)) continue;
      const answer = yield* music.isPlaylistGone?.(id) ?? Effect.undefined;
      if (answer !== undefined) answers.set(id, answer);
    }
  });

  const musicStays = (owner: SourceDetails): Stays => {
    const gone = music.goneFrom(owner);
    return (download) => {
      if (!("trackIds" in download)) return [download];
      const { kind, id, trackIds, addedAt = 0 } = download;
      if (kind === "playlist" && answers.get(id) === true && !music.playlist(id))
        return trackIds.some(isInUse) ? [download] : [];
      if (!gone) return [download];
      const rest = trackIds.filter((one) => isInUse(one) || !gone.track(one, addedAt));
      // An album gets another ID when its tags change. The server still has these Tracks, so they stay.
      if (kind === "album" && gone.album(id, addedAt))
        return rest.map((one) => ({ kind: "track", id: one, trackIds: [one], addedAt }));
      if (rest.length === 0) return [];
      return rest.length === trackIds.length ? [download] : [{ ...download, trackIds: rest }];
    };
  };

  const spokenStays = (owner: SourceDetails): Stays => {
    const isBookGone = books.goneFrom(owner);
    const isEpisodeGone = shows.goneFrom(owner);
    return (download) => {
      const { kind, id, addedAt = 0 } = download;
      const isGone =
        kind === "book"
          ? isBookGone?.(id, addedAt)
          : kind === "episode" && isEpisodeGone?.(download, addedAt);
      return isGone && !isInUse(id) ? [] : [download];
    };
  };

  /** Gives whether all of it could be saved. */
  const look = Effect.gen(function* () {
    // Until then, what goes on playing isn't known.
    if (listening.getState().isLooking) return true;
    let isSaved = true;
    const spokenOwner = kept["books-and-shows"].owner();
    if (spokenOwner)
      isSaved = yield* kept["books-and-shows"].keepOnly(spokenOwner, spokenStays(spokenOwner));
    const musicOwner = kept.music.owner();
    if (!musicOwner) return isSaved;
    yield* findGonePlaylists(musicOwner);
    return (yield* kept.music.keepOnly(musicOwner, musicStays(musicOwner))) && isSaved;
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
