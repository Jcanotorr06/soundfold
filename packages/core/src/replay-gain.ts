import type { Track } from "./sources.ts";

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
