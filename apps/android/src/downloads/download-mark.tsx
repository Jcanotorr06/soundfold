import type { DownloadState } from "@soundfold/core";
import type { IconName } from "@soundfold/design";

import { View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { type HeardItem, useDownloadState } from "./use-downloads.ts";

/** Words always say the same beside them, or to a screen reader. */
export const stateIcons = {
  waiting: "clock",
  "under-way": "arrowCircleDown",
  retrying: "arrowsClockwise",
  failed: "warningCircle",
  downloaded: "arrowCircleDownFill",
} satisfies Record<DownloadState, IconName>;

/** Shows how far a Download is. What it is in says so to a screen reader. */
export function DownloadMark({ item }: { readonly item: HeardItem }) {
  const state = useDownloadState(item);
  return (
    state && (
      <View className="self-center">
        <Icon name={stateIcons[state]} size={18} color="--muted-foreground" />
      </View>
    )
  );
}

/**
 * The same in the corner of a cover that no button uses, and that a narrow or a low cover has too. It needs a
 * parent that is as large as the square of the cover.
 */
export function CoverDownloadMark({ item }: { readonly item: HeardItem }) {
  const state = useDownloadState(item);
  return (
    state && (
      <View className="absolute start-2 bottom-2 rounded-full bg-background p-1">
        <Icon name={stateIcons[state]} size={18} />
      </View>
    )
  );
}
