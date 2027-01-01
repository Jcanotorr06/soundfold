import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import * as Result from "effect/Result";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useCore } from "../player/use-player.ts";
import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";

/** Puts Tracks in the Queue, and tells a screen reader so. */
export function useAddToQueue() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  return async (tracks: ReadonlyArray<Track>, where: "next" | "last") => {
    if (!core) return;
    const added = await run(core.commands.player.add(tracks, where));
    if (Result.isSuccess(added) && added.success > 0)
      announce(where === "next" ? t`Plays next` : t`Added to the Queue`);
  };
}

/** What the menu of a Track or an album has for the Queue. */
export function AddToQueueItems({
  tracks,
}: {
  /** Looked up once one is chosen. */
  readonly tracks: () => ReadonlyArray<Track>;
}) {
  const { t } = useLingui();
  const add = useAddToQueue();
  return (
    <>
      <DropdownMenuItem onClick={() => void add(tracks(), "next")}>{t`Play next`}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => void add(tracks(), "last")}>
        {t`Add to Queue`}
      </DropdownMenuItem>
    </>
  );
}
