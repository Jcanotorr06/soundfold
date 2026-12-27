import { compareOnRecord } from "./sorting.ts";
import type { Track } from "./sources.ts";

/** Which value to use. "automatic" is the album's where an album plays in order. */
export type ReplayGain = "automatic" | "album" | "track" | "off";

/**
 * How much louder or quieter to play a Track. Playing an album in order uses the album's value, so that
 * its quiet Tracks stay quiet. A Track is never made so loud that it distorts, and one without values
 * plays unchanged.
 */
export function replayGainDb(track: Track, inAlbumOrder: boolean) {
  const { albumGainDb, albumPeak, trackGainDb, trackPeak } = track;
  const useAlbum = inAlbumOrder ? albumGainDb !== undefined : trackGainDb === undefined;
  const gain = useAlbum ? albumGainDb : trackGainDb;
  if (gain === undefined) return 0;
  const peak = useAlbum ? (albumPeak ?? trackPeak) : trackPeak;
  // Nobody knows how loud it can get without a peak.
  const highest = peak === undefined || peak <= 0 ? 0 : -20 * Math.log10(peak);
  return Math.min(gain, highest);
}

/**
 * The gain of each Track in a Queue. An album plays in order where at least two of its Tracks follow each
 * other in the order of the record.
 */
export function queueGainsDb(
  tracks: ReadonlyArray<Track>,
  isShuffled: boolean,
  setting: ReplayGain,
): ReadonlyArray<number> {
  if (setting === "off") return tracks.map(() => 0);
  if (setting !== "automatic" || isShuffled)
    return tracks.map((track) => replayGainDb(track, setting === "album"));
  const runs: Array<Array<Track>> = [];
  for (const track of tracks) {
    const run = runs.at(-1);
    const before = run?.at(-1);
    const follows =
      before?.albumId === track.albumId &&
      // Tracks without numbers are in whatever order the album lists them.
      before.id !== track.id &&
      compareOnRecord(before, track) <= 0;
    if (run && follows) run.push(track);
    else runs.push([track]);
  }
  return runs.flatMap((run) => run.map((track) => replayGainDb(track, run.length > 1)));
}
