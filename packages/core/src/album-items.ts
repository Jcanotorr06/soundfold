import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { PlaybackItem } from "./player.ts";
import { replayGainDb } from "./replay-gain.ts";
import type { Track } from "./sources.ts";

export const toMusicItem = (
  track: Track,
  /** Whether to use the album's gain, as while it plays in order. */
  inAlbumOrder: boolean,
  /** Where the cover is on this device. */
  cover: string | undefined,
): PlaybackItem => ({
  ...(cover === undefined ? {} : { cover: Redacted.make(cover) }),
  id: track.id,
  albumId: track.albumId,
  medium: "music",
  title: track.title,
  secondLine: track.artist,
  durationSeconds: track.durationSeconds,
  gainDb: replayGainDb(track, inAlbumOrder),
  speed: 1,
});

/** An album's Tracks, ready to play. Gives nothing when the library doesn't have the album. */
export const albumItems = Effect.fnUntraced(function* (
  library: RunningMusicLibrary,
  albumId: string,
  /** Whether to use the album's gain, as while it plays in order. */
  inAlbumOrder: boolean,
) {
  const found = library.album(albumId);
  if (!found) return undefined;
  const { coverId } = found.album;
  const address =
    coverId === undefined
      ? undefined
      : yield* Effect.orElseSucceed(library.covers.load(coverId), () => undefined);
  return found.tracks.map((track) => toMusicItem(track, inAlbumOrder, address));
});
