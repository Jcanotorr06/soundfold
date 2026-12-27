import { useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { Lit } from "../cover-light/cover-light.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { useCurrentTrack } from "./use-player.ts";
import { Volume } from "./volume.tsx";

/** What is played, on every page but the player's own. It is there once there is a Queue. */
export function BottomBar() {
  const { t } = useLingui();
  const track = useCurrentTrack();
  if (!track) return null;
  return (
    <Lit className="border-t">
      <section
        aria-label={t`Player`}
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-gutter py-2 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_9rem] md:gap-x-6"
      >
        <div className="relative flex min-w-0 grow basis-40 items-center gap-3">
          <Link
            to="/player"
            // Always the same, so that a screen reader doesn't announce the next Track.
            aria-label={t`Open the player`}
            className="w-12 shrink-0 rounded-xs after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <LibraryCover coverId={track.coverId} />
          </Link>
          <div className="min-w-0 wrap-anywhere">
            <p className="text-caption font-bold">{track.title}</p>
            <p className="text-caption text-muted-foreground">{track.artist}</p>
          </div>
        </div>
        <PlayerControls size="icon" />
        <div className="basis-full">
          <ProgressLine withTimes="when-wide" />
        </div>
        <div className="max-md:hidden">
          <Volume />
        </div>
      </section>
    </Lit>
  );
}
