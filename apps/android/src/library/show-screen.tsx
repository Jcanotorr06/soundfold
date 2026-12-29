import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { Show } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { CheckBox } from "../components/check-box.tsx";
import { Text } from "../components/text.tsx";
import { ShowSpeed } from "../playback/speed-select.tsx";
import { EpisodeList } from "./episode-list.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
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

function ShownShow({ show: { id, title, author, coverId, episodes } }: { readonly show: Show }) {
  const { t } = useLingui();
  const [unfinishedOnly, setUnfinishedOnly] = useState(false);
  const listed = useShowsLibrary((library) => library.episodesOf(id, unfinishedOnly)) ?? [];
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
                  ? t`Your server has no Episodes of this Show yet.`
                  : t`You finished every Episode.`}
              </Text>
            )}
          </View>
        </>
      }
    />
  );
}
