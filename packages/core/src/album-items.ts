import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { PlaybackItem } from "./player.ts";
import { replayGainDb } from "./replay-gain.ts";
import type { Track } from "./sources.ts";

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
  const cover = address === undefined ? {} : { cover: Redacted.make(address) };
  const toItem = (track: Track): PlaybackItem => ({
    ...cover,
    id: track.id,
    medium: "music",
    title: track.title,
    secondLine: track.artist,
    durationSeconds: track.durationSeconds,
    gainDb: replayGainDb(track, inAlbumOrder),
    speed: 1,
  });
  return found.tracks.map(toItem);
});
