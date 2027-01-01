import { useLingui } from "@lingui/react/macro";
import { currentSpoken, defaultSkips, hasFailed, isLastTrack, willPause } from "@soundfold/core";
import { skipText } from "@soundfold/text";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useParked } from "./parked-covers.tsx";
import { PlayPauseIcon } from "./play-pause-icon.tsx";
import { SkipIcon } from "./skip-icon.tsx";
import { useCore, useListening } from "./use-player.ts";

/**
 * Previous, play or pause, and next. A Book and an Episode have back and forward instead. In the collapsed player they are
 * smaller, and a narrow window has no room there for the first one. With two Mediums Parked, it has none for
 * the last one either.
 */
export function PlayerControls({ collapsed = false }: { readonly collapsed?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(willPause);
  const failed = useListening(hasFailed);
  const isChecking = useListening((state) => state.isChecking);
  const isLast = useListening(isLastTrack);
  const isSpoken = useListening((state) => currentSpoken(state) !== undefined);
  const { backSeconds, forwardSeconds } =
    useListening(({ player }) => player.item?.skips) ?? defaultSkips;
  const isCrowded = useParked().length > 1;
  if (!core) return null;
  const { play, pause, previous, next } = core.commands.player;
  const size = collapsed ? "icon" : "icon-lg";
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <div className={collapsed ? "max-md:hidden" : ""}>
        <Button
          variant="ghost"
          size={size}
          aria-label={isSpoken ? skipText("back", backSeconds) : t`Previous`}
          onClick={() => void run(previous)}
        >
          {isSpoken ? (
            <SkipIcon name="arrowCounterClockwise" seconds={backSeconds} />
          ) : (
            <Icon name="skipBackFill" />
          )}
        </Button>
      </div>
      <Button
        size={collapsed ? "icon-inset" : "icon-lg"}
        aria-label={playing ? t`Pause` : failed ? t`Try again` : t`Play`}
        aria-busy={isChecking}
        onClick={() => void run(playing ? pause : play)}
      >
        <PlayPauseIcon />
      </Button>
      <div className={collapsed && isCrowded ? "max-md:hidden" : ""}>
        <Button
          variant="ghost"
          size={size}
          aria-label={isSpoken ? skipText("forward", forwardSeconds) : t`Next`}
          disabled={!isSpoken && (isLast ?? true)}
          // Reaching the last Track mustn't take focus away from here.
          focusableWhenDisabled
          onClick={() => void run(next)}
        >
          {isSpoken ? (
            <SkipIcon name="arrowClockwise" seconds={forwardSeconds} />
          ) : (
            <Icon name="skipForwardFill" className={collapsed ? "size-5 max-md:size-5.5" : ""} />
          )}
        </Button>
      </div>
    </div>
  );
}
