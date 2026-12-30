import { useLingui } from "@lingui/react/macro";
import type { EpisodeInShow } from "@soundfold/core";
import * as Result from "effect/Result";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";

import { useCore } from "../player/use-player.ts";
import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";

export function AddToUpNextItems({ episode }: { readonly episode: EpisodeInShow }) {
  const { t } = useLingui();
  const core = useCore();
  const run = useCommand();
  const { id, showId, libraryId, title } = episode;
  if (!core?.upNext || !libraryId) return null;

  async function add(at: "first" | "last") {
    if (!core || !libraryId) return;
    const saved = await run(
      core.commands.upNext({ kind: "add", episode: { id, showId, libraryId }, at }),
    );
    if (Result.isSuccess(saved) && saved.success) announce(t`Added ${title} to Up Next`);
  }
  return (
    <>
      <DropdownMenuItem
        onClick={() => void add("first")}
      >{t`Add first in Up Next`}</DropdownMenuItem>
      <DropdownMenuItem onClick={() => void add("last")}>{t`Add last in Up Next`}</DropdownMenuItem>
    </>
  );
}

export function AddToUpNextButton({
  episode,
  onPage = false,
}: {
  readonly episode: EpisodeInShow;
  readonly onPage?: boolean;
}) {
  const { t } = useLingui();
  const core = useCore();
  const title = episode.title;
  if (!core?.upNext || !episode.libraryId) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          onPage ? (
            <Button variant="secondary" />
          ) : (
            <Button variant="ghost" size="icon" aria-label={t`Add ${title} to Up Next`} />
          )
        }
      >
        <Icon name="queue" />
        {onPage && t`Add to Up Next`}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <AddToUpNextItems episode={episode} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
