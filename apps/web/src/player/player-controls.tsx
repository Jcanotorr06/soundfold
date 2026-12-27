import { useLingui } from "@lingui/react/macro";
import { isLastTrack, isPlaying } from "@soundfold/core";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/**
 * Previous, play or pause, and next. In the collapsed player they are smaller, and a narrow window has no
 * room there for previous.
 */
export function PlayerControls({ collapsed = false }: { readonly collapsed?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack);
  if (!core) return null;
  const { play, pause, skip } = core.commands.player;
  const size = collapsed ? "icon" : "icon-lg";
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <div className={collapsed ? "max-md:hidden" : ""}>
        <Button
          variant="ghost"
          size={size}
          aria-label={t`Previous`}
          onClick={() => void run(skip(-1))}
        >
          <Icon name="skipBackFill" />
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
        aria-label={t`Next`}
        disabled={isLast ?? true}
        // Reaching the last Track mustn't take focus away from here.
        focusableWhenDisabled
        onClick={() => void run(skip(1))}
      >
        <Icon name="skipForwardFill" />
      </Button>
    </div>
  );
}
