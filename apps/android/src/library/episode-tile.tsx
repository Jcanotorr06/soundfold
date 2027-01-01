import type { EpisodeOfShow } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable } from "react-native";

import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Name } from "../components/text.tsx";
import { useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { useAddToUpNext } from "./add-to-up-next.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useEpisodeCompletion } from "./use-completion.ts";
import { useGoToShow } from "./use-go-to.ts";

/** The items of the menu of an Episode that is shown beside those of other Shows. */
export function useEpisodeMenu() {
  const goToShow = useGoToShow();
  const completion = useEpisodeCompletion();
  const add = useAddToUpNext();
  const download = useSpokenDownloadMenu();
  return (episode: EpisodeOfShow): ReadonlyArray<MenuItem> => [
    ...add(episode),
    ...completion(episode.id, episode.heard?.finished),
    goToShow(episode.showId),
    ...download(episode),
  ];
}

/** An Episode in a row of covers. It opens its page. */
export function EpisodeTile({
  episode,
  spoken,
  children,
}: {
  readonly episode: EpisodeOfShow;
  /** What a screen reader says for `children`. */
  readonly spoken: string;
  /** More about it, below its Show. */
  readonly children: ReactNode;
}) {
  const router = useRouter();
  const menu = useEpisodeMenu();
  const { id, title, show } = episode;
  return (
    <WithMenu name={title} items={() => menu(episode)} className="relative" belowCover>
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={[title, show.title, spoken].join(", ")}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/episodes/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={show.coverId} library="shows" />
          <Name className="mt-3 pe-9 text-body text-foreground">{title}</Name>
          <Name className="text-caption text-muted-foreground">{show.title}</Name>
          {children}
        </Pressable>
      )}
    </WithMenu>
  );
}
