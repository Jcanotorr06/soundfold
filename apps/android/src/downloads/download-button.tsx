import { useLingui } from "@lingui/react/macro";
import type { DownloadItem, Track } from "@soundfold/core";

import { Text } from "../components/text.tsx";
import { QuietButton } from "../library/play-buttons.tsx";
import { useDownloadMenu, useDownloadProgress } from "./use-downloads.ts";

/** Downloads an album or a playlist from its page, or removes that Download, also halfway. */
export function DownloadButton({
  item,
  tracks,
}: {
  readonly item: DownloadItem;
  readonly tracks: ReadonlyArray<Track>;
}) {
  const progress = useDownloadProgress(item);
  const [action] = useDownloadMenu()(item, () => tracks);
  // Without Tracks there is only an earlier Download to remove.
  if (!action || (!progress && tracks.length === 0)) return null;
  return (
    <QuietButton
      name={action.name}
      icon={progress ? "arrowCircleDownFill" : "arrowCircleDown"}
      onPress={action.onPress}
    />
  );
}

/** How far the Download of an album or a playlist is. */
export function DownloadProgress({ item }: { readonly item: DownloadItem }) {
  const { t } = useLingui();
  const progress = useDownloadProgress(item);
  if (!progress) return null;
  const { finished, total } = progress;
  return (
    <Text className="mt-2 text-body text-muted-foreground">
      {finished === total ? t`Downloaded` : t`Downloaded ${finished} of ${total}`}
    </Text>
  );
}
