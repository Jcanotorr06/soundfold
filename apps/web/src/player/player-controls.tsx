import { useLingui } from "@lingui/react/macro";
import { defaultSkips, isLastTrack, isPlaying } from "@soundfold/core";
import { skipText } from "@soundfold/text";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { SkipIcon } from "./skip-icon.tsx";
import { useCore, useCurrentBook, useListening } from "./use-player.ts";

/**
 * Previous, play or pause, and next. A Book has back and forward instead. In the collapsed player they are
 * smaller, and a narrow window has no room there for the first one.
 */
export function PlayerControls({ collapsed = false }: { readonly collapsed?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack);
  const isBook = useCurrentBook() !== undefined;
  const { backSeconds, forwardSeconds } =
    useListening(({ player }) => player.item?.skips) ?? defaultSkips;
  if (!core) return null;
  const { play, pause, skip, jump } = core.commands.player;
  const size = collapsed ? "icon" : "icon-lg";
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <div className={collapsed ? "max-md:hidden" : ""}>
        <Button
          variant="ghost"
          size={size}
          aria-label={isBook ? skipText("back", backSeconds) : t`Previous`}
          onClick={() => void run(isBook ? jump(-backSeconds) : skip(-1))}
        >
          {isBook ? (
            <SkipIcon name="arrowCounterClockwise" seconds={backSeconds} />
          ) : (
            <Icon name="skipBackFill" />
          )}
        </Button>
      </div>
      <Button
        size={size}
        aria-label={playing ? t`Pause` : t`Play`}
        onClick={() => void run(playing ? pause : play)}
      >
        <Icon name={playing ? "pauseFill" : "playFill"} />
      </Button>
      <Button
        variant="ghost"
        size={size}
        aria-label={isBook ? skipText("forward", forwardSeconds) : t`Next`}
        disabled={!isBook && (isLast ?? true)}
        // Reaching the last Track mustn't take focus away from here.
        focusableWhenDisabled
        onClick={() => void run(isBook ? jump(forwardSeconds) : skip(1))}
      >
        {isBook ? (
          <SkipIcon name="arrowClockwise" seconds={forwardSeconds} />
        ) : (
          <Icon name="skipForwardFill" />
        )}
      </Button>
    </div>
  );
}
