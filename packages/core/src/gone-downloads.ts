import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type { StoreApi } from "zustand/vanilla";

import type { startBooksAndShows } from "./books-and-shows-library.ts";
import type { Download } from "./download-files.ts";
import type { RunningDownloads } from "./downloads.ts";
import type { ListeningState } from "./listening.ts";
import { itemInUse, lookAgain } from "./look-again.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { SourceDetails } from "./source-connection.ts";

/** How long what the server said of a playlist is good for. */
const ANSWER_MILLIS = 10 * 60_000;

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
  const isInUse = (id: string) => itemInUse(listening.getState()) === id;

  /**
   * Whether playlists that the server doesn't list are gone, and when it was asked. It can also have given
   * no answer. It isn't asked again at every change.
   */
  let answers = new Map<string, { readonly isGone: boolean | undefined; readonly at: number }>();
  let answeredFor: SourceDetails | undefined;

  const findGonePlaylists = Effect.fnUntraced(function* (owner: SourceDetails) {
    if (answeredFor !== owner) answers = new Map();
    answeredFor = owner;
    for (const { kind, id } of kept.music.all()) {
      if (kind !== "playlist" || music.playlist(id)) continue;
      const at = yield* Clock.currentTimeMillis;
      const last = answers.get(id);
      // A clock that was turned back says nothing.
      if (last && (last.isGone || (at >= last.at && at - last.at < ANSWER_MILLIS))) continue;
      answers.set(id, { isGone: yield* music.isPlaylistGone?.(id) ?? Effect.undefined, at });
    }
  });

  const musicStays = (owner: SourceDetails): Stays => {
    const gone = music.goneFrom(owner);
    return (download) => {
      if (!("trackIds" in download)) return [download];
      const { kind, id, trackIds, addedAt = 0 } = download;
      if (kind === "playlist" && answers.get(id)?.isGone && !music.playlist(id))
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
      isSaved = yield* kept["books-and-shows"].keepOnly(spokenOwner, () =>
        spokenStays(spokenOwner),
      );
    const musicOwner = kept.music.owner();
    if (!musicOwner) return isSaved;
    yield* findGonePlaylists(musicOwner);
    return (yield* kept.music.keepOnly(musicOwner, () => musicStays(musicOwner))) && isSaved;
  });

  yield* lookAgain(
    (changed) => [
      music.state.subscribe(changed),
      books.state.subscribe(changed),
      shows.state.subscribe(changed),
      subscribe(changed),
      listening.subscribe((now, before) => {
        const isSame = itemInUse(now) === itemInUse(before) && now.isLooking === before.isLooking;
        if (!isSame) changed();
      }),
    ],
    look,
  );
});
