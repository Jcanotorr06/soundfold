import { useLingui } from "@lingui/react/macro";
import { currentTrack, type Track } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import { clockText, spokenClock } from "@soundfold/text";
import { WithMenu } from "#components/with-menu.tsx";
import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { useListening } from "../player/use-player.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";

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
  /** Missing where the Track isn't on its album's page. */
  readonly albumArtist?: string;
  readonly showNumber?: boolean;
  readonly measure?: (row: HTMLLIElement | null) => void;
  readonly rowIndex?: number;
  readonly rowCount?: number;
  readonly onPlay: () => void;
}) {
  const { t } = useLingui();
  const { id, albumId, title, artist, trackNumber, durationSeconds } = track;
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === id);
  return (
    <li
      ref={measure}
      data-index={rowIndex}
      aria-posinset={rowIndex === undefined ? undefined : rowIndex + 1}
      aria-setsize={rowCount}
      className="border-b last:border-0"
    >
      <WithMenu
        name={title}
        className="flex items-center"
        items={
          <>
            <AddToQueueItems tracks={() => [track]} />
            {albumArtist === undefined && (
              <DropdownMenuItem
                render={<Link to="/library/albums/$albumId" params={{ albumId }} />}
              >
                {t`Go to album`}
              </DropdownMenuItem>
            )}
          </>
        }
      >
        <button
          type="button"
          aria-current={isCurrent}
          className="flex min-h-14 min-w-0 flex-1 items-baseline gap-4 rounded-sm py-3 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:font-bold"
          onClick={onPlay}
        >
          {showNumber && (
            <span className="min-w-6 text-end text-muted-foreground tabular-nums">
              {trackNumber}
            </span>
          )}
          <span className="min-w-0 grow">
            <span className="block text-body">{title}</span>
            {artist !== albumArtist && (
              <span className="block text-caption text-muted-foreground">{artist}</span>
            )}
          </span>
          <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
            <span aria-hidden>{clockText(durationSeconds)}</span>
            <span className="sr-only">{spokenClock(durationSeconds)}</span>
          </span>
        </button>
        <FavouriteButton kind="track" id={id} title={title} />
      </WithMenu>
    </li>
  );
}
