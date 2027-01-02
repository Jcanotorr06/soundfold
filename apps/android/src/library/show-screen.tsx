import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Show } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { CheckBox } from "../components/check-box.tsx";
import { Text } from "../components/text.tsx";
import { useAutomaticDownloads } from "../downloads/use-downloads.ts";
import { ShowSpeed } from "../playback/speed-select.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { EpisodeList } from "./episode-list.tsx";
import { PageFilter, useNothingDownloaded } from "./downloaded-filter.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { useShownLibrary } from "./use-library.ts";
import { useShowsLibrary } from "./use-shows-library.ts";

export function ShowScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const show = useShowsLibrary((library) => library.show(id));
  if (show) return <ShownShow show={show} />;
  return (
    <MissingScreen heading={t`Show`} intro={t`This Show isn't in your library.`} library="shows" />
  );
}

/** Whether its next Episode plays by itself, once Up Next has nothing. */
function AutoPlay({ showId }: { readonly showId: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const isOff = useListening((state) => state.showsWithoutAutoPlay.has(showId)) ?? false;
  if (!core) return null;
  return (
    <View className="mt-2">
      <CheckBox
        label={t`Auto-play the next Episode`}
        checked={!isOff}
        onPress={() => void run(core.commands.player.setAutoPlay(showId, isOff))}
      />
    </View>
  );
}

/** Whether its new Episodes are Downloaded by themselves. */
function AutomaticDownloads({ showId }: { readonly showId: string }) {
  const { t } = useLingui();
  const automatic = useAutomaticDownloads(showId);
  if (!automatic) return null;
  return (
    <CheckBox
      label={t`Download new Episodes automatically`}
      checked={automatic.isOn}
      onPress={automatic.toggle}
    />
  );
}

function ShownShow({ show: { id, title, author, coverId } }: { readonly show: Show }) {
  const { t } = useLingui();
  const [unfinishedOnly, setUnfinishedOnly] = useState(false);
  const episodes = useShownLibrary("shows", (library) => library.show(id))?.episodes ?? [];
  const listed =
    useShownLibrary("shows", (library) => library.episodesOf(id, unfinishedOnly)) ?? [];
  const nothingDownloaded = useNothingDownloaded();
  return (
    <EpisodeList
      episodes={listed}
      isOfOneShow
      header={
        <>
          <ItemHeader
            name={title}
            coverId={coverId}
            library="shows"
            intro={author}
            about={
              <>
                <Text className="mt-2 text-body text-muted-foreground">
                  {plural(episodes.length, { one: "# Episode", other: "# Episodes" })}
                </Text>
                <ShowSpeed showId={id} />
                <AutoPlay showId={id} />
                <AutomaticDownloads showId={id} />
                <PageFilter />
              </>
            }
          />
          <View className="px-gutter pb-2">
            <LoadingLine library="shows" />
            {episodes.length > 0 && (
              <CheckBox
                label={t`Unfinished only`}
                checked={unfinishedOnly}
                onPress={() => setUnfinishedOnly(!unfinishedOnly)}
              />
            )}
            {listed.length === 0 && (
              <Text className="mt-4 text-body text-muted-foreground">
                {episodes.length === 0
                  ? (nothingDownloaded ?? t`Your server has no Episodes of this Show yet.`)
                  : t`You finished every Episode.`}
              </Text>
            )}
          </View>
        </>
      }
    />
  );
}
