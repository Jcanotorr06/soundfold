import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { useRouter } from "expo-router";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useAddToUpNext } from "./add-to-up-next.tsx";
import { HeardLine } from "./heard-line.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { UnfinishedRow } from "./unfinished-row.tsx";
import { useEpisodeCompletion } from "./use-completion.ts";
import { useEpisodeLength } from "./use-episode-length.ts";
import { useGoToShow } from "./use-go-to.ts";
import { useShowsLibrary } from "./use-shows-library.ts";

const nothing: ReadonlyArray<EpisodeOfShow> = [];

export function UnfinishedEpisodesRow() {
  const { t } = useLingui();
  const unfinished = useShowsLibrary((library) => library.unfinished()) ?? nothing;
  return (
    <UnfinishedRow name={t`Unfinished Episodes`} items={unfinished} idOf={({ id }) => id}>
      {(episode) => <Unfinished episode={episode} />}
    </UnfinishedRow>
  );
}

function Unfinished({ episode }: { readonly episode: EpisodeOfShow }) {
  const router = useRouter();
  const goToShow = useGoToShow();
  const completion = useEpisodeCompletion();
  const add = useAddToUpNext();
  const { shown, spoken } = useEpisodeLength()(episode);
  const { id, title, show, heard } = episode;
  return (
    <WithMenu
      name={title}
      items={() => [...add(episode), ...completion(episode.id), goToShow(show.id)]}
      className="relative"
      belowCover
    >
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={[title, show.title, spoken].join(", ")}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/episodes/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={show.coverId} library="shows" />
          <Text className="mt-3 pe-9 text-body text-foreground">{title}</Text>
          <Text className="pe-9 text-caption text-muted-foreground">{show.title}</Text>
          <HeardLine share={heard?.share ?? 0} className="mt-2" />
          <Text className="mt-1 text-caption text-muted-foreground">{shown}</Text>
        </Pressable>
      )}
    </WithMenu>
  );
}
