import { useLingui } from "@lingui/react/macro";
import type { EpisodeInShow } from "@soundfold/core";
import * as Result from "effect/Result";
import { useState } from "react";
import { AccessibilityInfo, Pressable } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Menu, type MenuItem } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";

export function useAddToUpNext() {
  const { t } = useLingui();
  const core = useCore();
  const run = useCommand();
  return ({ id, showId, libraryId, title }: EpisodeInShow): ReadonlyArray<MenuItem> => {
    if (!core?.upNext || !libraryId) return [];
    const episode = { id, showId, libraryId };
    async function add(at: "first" | "last") {
      if (!core) return;
      const saved = await run(core.commands.upNext({ kind: "add", episode, at }));
      if (Result.isSuccess(saved) && saved.success) {
        AccessibilityInfo.announceForAccessibility(t`Added ${title} to Up Next`);
      }
    }
    return [
      { name: t`Add first in Up Next`, onPress: () => void add("first") },
      { name: t`Add last in Up Next`, onPress: () => void add("last") },
    ];
  };
}

export function AddToUpNextButton({
  episode,
  onPage = false,
}: {
  readonly episode: EpisodeInShow;
  readonly onPage?: boolean;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const add = useAddToUpNext();
  const { title } = episode;
  const items = add(episode);
  if (!items.length) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onPage ? t`Add to Up Next` : t`Add ${title} to Up Next`}
        accessibilityState={{ expanded: open }}
        className={
          onPage
            ? "min-h-12 flex-row items-center justify-center gap-2 rounded-full bg-secondary px-4 py-2 active:opacity-70"
            : "size-12 items-center justify-center rounded-full active:bg-secondary"
        }
        onPress={() => setOpen(true)}
      >
        <Icon name="queue" />
        {onPage && <Text className="shrink text-lg text-foreground">{t`Add to Up Next`}</Text>}
      </Pressable>
      {open && <Menu name={title} items={items} close={() => setOpen(false)} />}
    </>
  );
}
