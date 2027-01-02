import type { DownloadState } from "@soundfold/core";
import type { IconName } from "@soundfold/design";

import { View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { useDownloadState } from "./use-downloads.ts";

/** Words always say the same beside them, or to a screen reader. */
export const stateIcons = {
  waiting: "clock",
  "under-way": "arrowCircleDown",
  retrying: "arrowsClockwise",
  failed: "warningCircle",
  downloaded: "arrowCircleDownFill",
} satisfies Record<DownloadState, IconName>;

/** Shows how far the Download of a Track is. The row that it is in says so to a screen reader. */
export function DownloadMark({ trackId }: { readonly trackId: string }) {
  const state = useDownloadState(trackId);
  return (
    state && (
      <View className="self-center">
        <Icon name={stateIcons[state]} size={18} color="--muted-foreground" />
      </View>
    )
  );
}
