import { useLingui } from "@lingui/react/macro";
import { type EpisodeOfShow, isEpisodeBegun } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { WithMenu } from "../components/menu.tsx";
import { Name, Text } from "../components/text.tsx";
import { DownloadMark } from "../downloads/download-mark.tsx";
import { useDownloadWords, useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { AddToUpNextButton, useAddToUpNext } from "./add-to-up-next.tsx";
import { HeardLine } from "./heard-line.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { RowList } from "./row-list.tsx";
import { useEpisodeCompletion } from "./use-completion.ts";
import { useGoToShow } from "./use-go-to.ts";
import { useEpisodeDetails } from "./use-episode-length.ts";
import { useFilterParam } from "./use-library.ts";

/** The line and the space above it, in dp. */
const LINE = 12;

/** Episodes below a header that scrolls with them. */
export function EpisodeList({
  episodes,
  isOfOneShow = false,
  header,
}: {
  readonly episodes: ReadonlyArray<EpisodeOfShow>;
  /** Where the page already says which Show they are of. */
  readonly isOfOneShow?: boolean;
  /** As wide as the screen. */
  readonly header: ReactElement;
}) {
  const goToShow = useGoToShow();
  const completion = useEpisodeCompletion();
  const add = useAddToUpNext();
  const download = useSpokenDownloadMenu();
  return (
    <RowList
      items={episodes}
      smallLines={isOfOneShow ? 1 : 2}
      extraOf={({ heard }) => (heard && !heard.finished ? LINE : 0)}
      header={header}
    >
      {(episode) => (
        <WithMenu
          name={episode.title}
          items={() => [
            ...add(episode),
            ...completion(episode.id, episode.heard?.finished),
            ...(isOfOneShow ? [] : [goToShow(episode.showId)]),
            ...download(episode),
          ]}
          className="grow flex-row items-center border-b border-border"
        >
          {(openMenu) => (
            <>
              <EpisodeLink episode={episode} withShow={!isOfOneShow} onHold={openMenu} />
              <PlayEpisode episode={episode} />
              <AddToUpNextButton episode={episode} />
            </>
          )}
        </WithMenu>
      )}
    </RowList>
  );
}

export function EpisodeLink({
  episode,
  withShow,
  onHold,
}: {
  readonly episode: EpisodeOfShow;
  readonly withShow: boolean;
  readonly onHold: () => void;
}) {
  const router = useRouter();
  const filter = useFilterParam();
  const { shown, spoken } = useEpisodeDetails(useNow())(episode);
  const { id, title, show, heard } = episode;
  const item = { kind: "episode", id } as const;
  const download = useDownloadWords(item);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[title, ...(withShow ? [show.title] : []), spoken, download]
        .filter(Boolean)
        .join(", ")}
      className="min-h-14 min-w-0 flex-1 flex-row items-center gap-4 py-3 active:bg-secondary"
      onPress={() => router.push({ pathname: "/library/episodes/[id]", params: { id, ...filter } })}
      onLongPress={onHold}
    >
      {withShow && (
        <View className="w-12">
          <LibraryCover coverId={show.coverId} library="shows" />
        </View>
      )}
      <View className="shrink grow">
        <Name className="text-body text-foreground">{title}</Name>
        {withShow && <Name className="text-caption text-muted-foreground">{show.title}</Name>}
        <Text className="text-caption text-muted-foreground">{shown}</Text>
        {heard && !heard.finished && <HeardLine share={heard.share} className="mt-2 max-w-48" />}
      </View>
      <DownloadMark item={item} />
    </Pressable>
  );
}

export function PlayEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const { id, title } = episode;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isEpisodeBegun(episode) ? t`Resume ${title}` : t`Play ${title}`}
      className="size-12 items-center justify-center rounded-full active:bg-secondary"
      onPress={() => {
        if (core) void run(core.commands.player.playEpisode(id));
      }}
    >
      <Icon name="playFill" />
    </Pressable>
  );
}
