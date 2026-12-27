import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import * as Result from "effect/Result";
import { AccessibilityInfo } from "react-native";

import type { MenuItem } from "../components/menu.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";

/** What the menu of a Track or an album has for the Queue. Its Tracks are looked up once one is chosen. */
export function useAddToQueue() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  return (tracks: () => ReadonlyArray<Track>): ReadonlyArray<MenuItem> => {
    async function add(where: "next" | "last", done: string) {
      if (!core) return;
      const added = await run(core.commands.player.add(tracks(), where));
      // What can be seen of it is elsewhere, or nothing at all.
      if (Result.isSuccess(added) && added.success > 0)
        AccessibilityInfo.announceForAccessibility(done);
    }
    return [
      { name: t`Play next`, onPress: () => void add("next", t`Plays next`) },
      { name: t`Add to Queue`, onPress: () => void add("last", t`Added to the Queue`) },
    ];
  };
}
