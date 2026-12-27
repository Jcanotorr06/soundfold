import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import { type ReactElement, useState } from "react";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCoveredScroller } from "../shell/bar-heights.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { TrackRow } from "./track-row.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function FavouritesScreen() {
  const { t } = useLingui();
  const [view, show] = useState<"tracks" | "albums">("tracks");
  const lists = useMusicLibrary((library) => library.favouriteLists());
  const ready = useMusicLibrary(
    (library) =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined,
  );
  const empty = ready && !lists?.[view].length;
  const header = (
    <View className="gap-4 pt-safe-offset-16 pb-6">
      <Text accessibilityRole="header" className="text-display text-foreground">
        {t`Favourites`}
      </Text>
      <ButtonLink href="/library" text={t`Go to Library`} look="secondary" />
      <LoadingLine />
      <ChoiceRow
        kind="tab"
        name={t`Favourites`}
        value={view}
        options={[
          { value: "tracks", label: t`Tracks` },
          { value: "albums", label: t`Albums` },
        ]}
        onChange={show}
      />
      {empty && (
        <Text className="text-body text-muted-foreground">
          {view === "tracks" ? t`No favourite Tracks yet.` : t`No favourite albums yet.`}
        </Text>
      )}
    </View>
  );
  return view === "albums" ? (
    <AlbumGrid albums={lists?.albums ?? []} header={header} />
  ) : (
    <FavouriteTracks tracks={lists?.tracks ?? []} header={header} />
  );
}

function FavouriteTracks({
  header,
  tracks,
}: {
  readonly header: ReactElement;
  readonly tracks: ReadonlyArray<Track>;
}) {
  const core = useCore();
  const run = useCommand();
  const { covered, ref, onFocus, onBlur } = useCoveredScroller<LegendListRef>();
  return (
    <View className="flex-1 bg-background" onFocus={onFocus} onBlur={onBlur}>
      <LegendList
        ref={ref}
        data={tracks}
        keyExtractor={({ id }) => id}
        recycleItems
        estimatedItemSize={60}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: covered + 32 }}
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            showNumber={false}
            onPlay={() => core && void run(core.commands.player.playFavourites(tracks, index))}
          />
        )}
      />
    </View>
  );
}
