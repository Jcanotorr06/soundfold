import { useLingui } from "@lingui/react/macro";
import type { LibraryOrder } from "@soundfold/core";
import { type ReactElement, useState } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { ArtistGrid } from "./group-grid.tsx";
import { TrackList } from "./track-list.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** What the listener marked with a heart: the Tracks, the albums and the artists, in a list each. */
export function Favourites({
  order,
  top,
  sort,
}: {
  readonly order: LibraryOrder;
  /** What is above the choice of a list. */
  readonly top: ReactElement;
  readonly sort: ReactElement;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [list, show] = useState<"tracks" | "albums" | "artists">("tracks");
  const lists = useMusicLibrary((library) => library.favouriteLists(order));
  const isKnown = useMusicLibrary(
    (library) =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined,
  );
  const empty = {
    tracks: t`No favourite Tracks yet.`,
    albums: t`No favourite albums yet.`,
    artists: t`No favourite artists yet.`,
  };
  const header = (
    <>
      {top}
      <View className="px-gutter pb-4">
        <ChoiceRow
          kind="tab"
          name={t`Favourites`}
          value={list}
          options={[
            { value: "tracks", label: t`Tracks` },
            { value: "albums", label: t`Albums` },
            { value: "artists", label: t`Artists` },
          ]}
          onChange={show}
        />
      </View>
      {sort}
      {isKnown && !lists?.[list].length && (
        <Text className="px-gutter text-body text-muted-foreground">{empty[list]}</Text>
      )}
    </>
  );
  switch (list) {
    case "tracks": {
      const tracks = lists?.tracks ?? [];
      return (
        <TrackList
          // Another order starts at its top.
          key={order}
          tracks={tracks}
          header={header}
          onPlay={(index) => core && void run(core.commands.player.playFavourites(tracks, index))}
        />
      );
    }
    case "albums":
      return <AlbumGrid key={order} albums={lists?.albums ?? []} header={header} />;
    case "artists":
      return <ArtistGrid key={order} artists={lists?.artists ?? []} header={header} />;
  }
}
