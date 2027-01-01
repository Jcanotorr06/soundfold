import { useLingui } from "@lingui/react/macro";
import type { DownloadItem, Track } from "@soundfold/core";

import { Text } from "../components/text.tsx";
import { QuietButton } from "../library/play-buttons.tsx";
import { useDownloadActions, useDownloadProgress } from "./use-downloads.ts";

/** Downloads an album or a playlist from its page, or removes that Download, also halfway. */
export function DownloadButton({
  item,
  tracks,
}: {
  readonly item: DownloadItem;
  readonly tracks: ReadonlyArray<Track>;
}) {
  const { t } = useLingui();
  const progress = useDownloadProgress(item);
  const actions = useDownloadActions()(item, () => tracks);
  if (!actions) return null;
  if (progress) {
    const isHere = progress.finished === progress.total;
    return (
      <QuietButton
        name={t`Remove Download`}
        icon={isHere ? "arrowCircleDownFill" : "arrowCircleDown"}
        onPress={actions.remove}
      />
    );
  }
  // An empty playlist has only an earlier Download to remove.
  if (!actions.canAdd || tracks.length === 0) return null;
  return <QuietButton name={t`Download`} icon="arrowCircleDown" onPress={actions.add} />;
}

/** How far the Download of an album or a playlist is. Below the buttons, so that they stay where they are. */
export function DownloadProgress({ item }: { readonly item: DownloadItem }) {
  const { t, i18n } = useLingui();
  const progress = useDownloadProgress(item);
  if (!progress) return null;
  const finished = i18n.number(progress.finished);
  const total = i18n.number(progress.total);
  return (
    <Text className="mt-4 text-body text-muted-foreground">
      {progress.finished === progress.total ? t`Downloaded` : t`Downloaded ${finished} of ${total}`}
    </Text>
  );
}
