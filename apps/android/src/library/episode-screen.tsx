import { useLingui } from "@lingui/react/macro";
import { type EpisodeOfShow, isEpisodeBegun } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { SpokenDownloadButton, SpokenDownloadStatus } from "../downloads/download-button.tsx";
import { useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { ResumeFromDevice } from "../playback/resume-from-device.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { AddToUpNextButton, useAddToUpNext } from "./add-to-up-next.tsx";
import { PageFilter } from "./downloaded-filter.tsx";
import { EpisodeList } from "./episode-list.tsx";
import { EpisodeNotes } from "./episode-notes.tsx";
import { HeardLine } from "./heard-line.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { PlayButton } from "./play-buttons.tsx";
import { useEpisodeCompletion } from "./use-completion.ts";
import { useEpisodeDetails } from "./use-episode-length.ts";
import { useFilterParam, useShownLibrary } from "./use-library.ts";
import { useShowsLibrary } from "./use-shows-library.ts";

export function EpisodeScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const episode = useShowsLibrary((library) => library.episode(id));
  // By its ID, so that another Episode doesn't start with the notes of this one.
  if (episode) return <ShownEpisode key={id} episode={episode} />;
  return (
    <MissingScreen
      heading={t`Episode`}
      intro={t`This Episode isn't in your library.`}
      library="shows"
    />
  );
}

function ShownEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const completion = useEpisodeCompletion();
  const add = useAddToUpNext();
  const download = useSpokenDownloadMenu();
  const { id, title, show, heard } = episode;
  const { shown, spoken } = useEpisodeDetails(useNow())(episode);
  const filter = useFilterParam();
  const others = useShownLibrary("shows", (library) => library.othersThan(episode)) ?? [];
  return (
    <EpisodeList
      episodes={others}
      isOfOneShow
      header={
        <>
          <ItemHeader
            name={title}
            coverId={show.coverId}
            library="shows"
            about={
              <>
                <Text accessibilityLabel={spoken} className="mt-2 text-body text-muted-foreground">
                  {shown}
                </Text>
                {heard && !heard.finished && (
                  <HeardLine share={heard.share} className="mt-2 max-w-48" />
                )}
                <View className="mt-6 flex-row flex-wrap items-center gap-2">
                  <PlayButton
                    name={isEpisodeBegun(episode) ? t`Resume` : t`Play`}
                    onPlay={() => {
                      if (core) void run(core.commands.player.playEpisode(id));
                    }}
                  />
                  <ButtonLink
                    href={{ pathname: "/library/shows/[id]", params: { id: show.id, ...filter } }}
                    text={show.title}
                    look="secondary"
                  />
                  <AddToUpNextButton episode={episode} onPage />
                  <SpokenDownloadButton spoken={episode} />
                  <WithMenu
                    name={title}
                    items={() => [
                      ...add(episode),
                      ...completion(id, episode.heard?.finished),
                      ...download(episode),
                    ]}
                    className=""
                  />
                </View>
                <SpokenDownloadStatus spoken={episode} />
                <ResumeFromDevice item={{ kind: "episode", id }} />
                <PageFilter />
              </>
            }
          />
          <View className="px-gutter">
            <LoadingLine library="shows" />
            <EpisodeNotes id={id} showId={show.id} />
            {others.length > 0 && (
              <Text
                accessibilityRole="header"
                className="mt-section mb-2 text-title text-foreground"
              >
                {t`More Episodes`}
              </Text>
            )}
          </View>
        </>
      }
    />
  );
}
