import { useLingui } from "@lingui/react/macro";
import type { Book, DownloadItem, EpisodeInShow, Track } from "@soundfold/core";

import { Text } from "../components/text.tsx";
import { QuietButton } from "../library/play-buttons.tsx";
import {
  itemOf,
  useDownloadProgress,
  useOnlyStreams,
  useSpokenDownloads,
  useTrackDownloads,
} from "./use-downloads.ts";

/** Downloads something from its page, or removes that Download, also halfway. */
function AddOrRemove({
  item,
  actions,
}: {
  readonly item: DownloadItem;
  readonly actions: ReturnType<ReturnType<typeof useSpokenDownloads>>;
}) {
  const { t } = useLingui();
  const progress = useDownloadProgress(item);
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
  if (!actions.add) return null;
  return <QuietButton name={t`Download`} icon="arrowCircleDown" onPress={actions.add} />;
}

/** For an album or a playlist. */
export function DownloadButton({
  item,
  tracks,
}: {
  readonly item: Parameters<ReturnType<typeof useTrackDownloads>>[0];
  readonly tracks: ReadonlyArray<Track>;
}) {
  const actions = useTrackDownloads()(item, () => tracks);
  // An empty playlist has only an earlier Download to remove.
  const shown = actions && tracks.length === 0 ? { remove: actions.remove } : actions;
  return <AddOrRemove item={item} actions={shown} />;
}

/** For a Book or an Episode. */
export function SpokenDownloadButton({ spoken }: { readonly spoken: Book | EpisodeInShow }) {
  return <AddOrRemove item={itemOf(spoken)} actions={useSpokenDownloads()(spoken)} />;
}

/** How far a Download is. Below the buttons, so that they stay where they are. */
export function DownloadProgress({ item }: { readonly item: DownloadItem }) {
  const { t, i18n } = useLingui();
  const progress = useDownloadProgress(item);
  if (!progress) return null;
  const { finished, total, percent } = progress;
  const words = () => {
    if (finished === total) return t`Downloaded`;
    if (percent === 0) return t`Waiting to Download`;
    if (percent !== undefined) {
      const share = i18n.number(percent / 100, { style: "percent" });
      return t`Downloaded ${share}`;
    }
    const [some, all] = [i18n.number(finished), i18n.number(total)];
    return t`Downloaded ${some} of ${all}`;
  };
  return <Text className="mt-4 text-body text-muted-foreground">{words()}</Text>;
}

/** How far the Download of a Book or an Episode is, or why it can't have one. */
export function SpokenDownloadStatus({ spoken }: { readonly spoken: Book | EpisodeInShow }) {
  const { t } = useLingui();
  const onlyStreams = useOnlyStreams(spoken);
  return (
    <>
      <DownloadProgress item={itemOf(spoken)} />
      {onlyStreams && (
        <Text className="mt-4 text-body text-muted-foreground">
          {t`This can only be streamed, because your phone can't play this type of audio by itself.`}
        </Text>
      )}
    </>
  );
}
