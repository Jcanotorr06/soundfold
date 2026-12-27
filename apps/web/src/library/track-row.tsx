import { currentTrack, type Track } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import { useListening } from "../player/use-player.ts";
import { FavouriteButton } from "./favourite-button.tsx";

export function TrackRow({
  track,
  albumArtist,
  showNumber = true,
  measure,
  rowIndex,
  rowCount,
  onPlay,
}: {
  readonly track: Track;
  readonly albumArtist?: string;
  readonly showNumber?: boolean;
  readonly measure?: (row: HTMLLIElement | null) => void;
  readonly rowIndex?: number;
  readonly rowCount?: number;
  readonly onPlay: () => void;
}) {
  const { id, title, artist, trackNumber, durationSeconds } = track;
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === id);
  return (
    <li
      ref={measure}
      data-index={rowIndex}
      aria-posinset={rowIndex === undefined ? undefined : rowIndex + 1}
      aria-setsize={rowCount}
      className="flex items-center border-b last:border-0"
    >
      <button
        type="button"
        aria-current={isCurrent}
        className="flex min-h-14 min-w-0 flex-1 items-baseline gap-4 rounded-sm py-3 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:font-bold"
        onClick={onPlay}
      >
        {showNumber && (
          <span className="min-w-6 text-end text-muted-foreground tabular-nums">{trackNumber}</span>
        )}
        <span className="min-w-0 grow">
          <span className="block text-body">{title}</span>
          {artist !== albumArtist && (
            <span className="block text-caption text-muted-foreground">{artist}</span>
          )}
        </span>
        <span className="text-muted-foreground tabular-nums">
          <span aria-hidden>{clockText(durationSeconds)}</span>
          <span className="sr-only">{spokenClock(durationSeconds)}</span>
        </span>
      </button>
      <FavouriteButton kind="track" id={id} title={title} />
    </li>
  );
}
