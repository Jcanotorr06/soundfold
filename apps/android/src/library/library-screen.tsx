import { useLingui } from "@lingui/react/macro";
import { type AlbumOrder, connectedMediums, mediumToBrowse } from "@soundfold/core";
import { libraryHeading } from "@soundfold/text";
import { useState } from "react";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { RecentQueuesRow } from "../playback/recent-queues.tsx";
import { useSetting } from "../settings/use-setting.ts";
import { Screen } from "../shell/screen.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function LibraryScreen() {
  const { t } = useLingui();
  const run = useCommand();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const last = useSetting((state) => state.libraryMedium);
  const mediums = connectedMediums(music.state, spoken.state);
  const medium = mediumToBrowse(mediums, last);
  // With one Medium there is nothing to choose.
  const choice = mediums.length > 1 && (
    <View className="mt-8">
      <ChoiceRow
        name={t`Medium`}
        kind="tab"
        value={medium}
        options={mediums.map((value) => ({ value, label: libraryHeading(value) }))}
        onChange={(libraryMedium) => void run(settings.change({ libraryMedium }))}
      />
    </View>
  );
  if (medium !== "music") {
    return (
      <Screen heading={t`Library`}>
        {choice}
        <Text className="mt-8 text-title text-muted-foreground">
          {t`What is on your servers will appear here.`}
        </Text>
      </Screen>
    );
  }
  return (
    <Albums>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {t`Library`}
      </Text>
      {choice}
    </Albums>
  );
}

function Albums({ children }: { readonly children: React.ReactNode }) {
  const { t } = useLingui();
  const [order, setOrder] = useState<AlbumOrder>("name");
  const albums = useMusicLibrary((library) => library.albums(order)) ?? [];
  const status = useMusicLibrary(({ state }) => state.getState().status);
  return (
    <AlbumGrid
      // Another order starts at its top.
      key={order}
      albums={albums}
      header={
        <View className="pt-safe-offset-16 pb-6">
          {children}
          <View className="mt-8">
            <LoadingLine />
            <RecentQueuesRow />
            <ButtonLink href="/library/favourites" text={t`Favourites`} look="secondary" />
          </View>
          <Text accessibilityRole="header" className="mt-4 text-heading text-foreground">
            {t`Albums`}
          </Text>
          <View className="mt-4">
            <ChoiceRow
              name={t`Sort by`}
              kind="radio"
              value={order}
              options={[
                { value: "name", label: t`Name` },
                { value: "year", label: t`Year` },
                { value: "recently-added", label: t`Recently added` },
                { value: "recently-played", label: t`Recently played` },
              ]}
              onChange={setOrder}
            />
          </View>
          {albums.length === 0 && status === "whole" && (
            <Text className="mt-6 text-title text-muted-foreground">
              {t`There is no music on your server yet.`}
            </Text>
          )}
        </View>
      }
    />
  );
}
