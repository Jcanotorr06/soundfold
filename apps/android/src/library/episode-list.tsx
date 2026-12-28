import type { EpisodeOfShow } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable, View } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useNow } from "../use-now.ts";
import { HeardLine } from "./heard-line.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { RowList } from "./row-list.tsx";
import { useGoToShow } from "./use-go-to.ts";
import { useEpisodeDetails } from "./use-episode-length.ts";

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
  return (
    <RowList
      items={episodes}
      smallLines={isOfOneShow ? 1 : 2}
      extraOf={({ heard }) => (heard && !heard.finished ? LINE : 0)}
      header={header}
    >
      {(episode) =>
        isOfOneShow ? (
          <View className="grow flex-row border-b border-border">
            <EpisodeLink episode={episode} />
          </View>
        ) : (
          <WithMenu
            name={episode.title}
            items={() => [goToShow(episode.showId)]}
            className="grow flex-row items-center border-b border-border"
          >
            {(openMenu) => <EpisodeLink episode={episode} withShow onHold={openMenu} />}
          </WithMenu>
        )
      }
    </RowList>
  );
}

function EpisodeLink({
  episode,
  withShow = false,
  onHold,
}: {
  readonly episode: EpisodeOfShow;
  readonly withShow?: boolean;
  readonly onHold?: () => void;
}) {
  const router = useRouter();
  const { shown, spoken } = useEpisodeDetails(useNow())(episode);
  const { id, title, show, heard } = episode;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[title, ...(withShow ? [show.title] : []), spoken].join(", ")}
      className="min-h-14 min-w-0 flex-1 flex-row items-center gap-4 py-3 active:bg-secondary"
      onPress={() => router.push({ pathname: "/library/episodes/[id]", params: { id } })}
      onLongPress={onHold}
    >
      {withShow && (
        <View className="w-12">
          <LibraryCover coverId={show.coverId} library="shows" />
        </View>
      )}
      <View className="shrink grow">
        <Text className="text-body text-foreground">{title}</Text>
        {withShow && <Text className="text-caption text-muted-foreground">{show.title}</Text>}
        <Text className="text-caption text-muted-foreground">{shown}</Text>
        {heard && !heard.finished && <HeardLine share={heard.share} className="mt-2 max-w-48" />}
      </View>
    </Pressable>
  );
}
