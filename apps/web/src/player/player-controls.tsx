import { useLingui } from "@lingui/react/macro";
import { isLastTrack, isPlaying } from "@soundfold/core";

import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { nextIcon, pauseIcon, playIcon, previousIcon } from "./icons.tsx";
import { useCore, useListening } from "./use-player.ts";

/** Previous, play or pause, and next. */
export function PlayerControls({ size }: { readonly size: "icon" | "icon-lg" }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack);
  if (!core) return null;
  const { play, pause, skip } = core.commands.player;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button
        variant="ghost"
        size={size}
        aria-label={t`Previous`}
        onClick={() => void run(skip(-1))}
      >
        {previousIcon}
      </Button>
      <Button
        size={size}
        aria-label={playing ? t`Pause` : t`Play`}
        onClick={() => void run(playing ? pause : play)}
      >
        {playing ? pauseIcon : playIcon}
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
        {nextIcon}
      </Button>
    </div>
  );
}
