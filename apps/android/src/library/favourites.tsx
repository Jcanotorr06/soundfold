import { useLingui } from "@lingui/react/macro";
import type { LibraryOrder } from "@soundfold/core";
import { type ReactElement, useRef, useState } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { useHasNoneDownloaded, useNothingDownloaded } from "./downloaded-filter.tsx";
import { ArtistGrid } from "./group-grid.tsx";
import { TrackList } from "./track-list.tsx";
import { useShownLibrary } from "./use-library.ts";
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
  /** The line with the order, which goes below that choice. */
  readonly sort: ReactElement;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [list, show] = useState<"tracks" | "albums" | "artists">("tracks");
  const scrolledRef = useRef(0);
  const nothingDownloaded = useNothingDownloaded();
  const hasNoneDownloaded = useHasNoneDownloaded("music");
  const lists = useShownLibrary("music", (library) => library.favouriteLists(order));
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
      <View className="px-gutter pb-2">
        <ChoiceRow
          name={t`Favourites`}
          testID="favourites"
          value={list}
          options={[
            { value: "tracks", label: t`Tracks` },
            { value: "albums", label: t`Albums` },
            { value: "artists", label: t`Artists` },
          ]}
          scrolledRef={scrolledRef}
          onChange={show}
        />
      </View>
      {sort}
      {(isKnown || hasNoneDownloaded) && !lists?.[list].length && (
        <Text className="px-gutter text-body text-muted-foreground">
          {nothingDownloaded ?? empty[list]}
        </Text>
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
          onPlay={(index) => core && void run(core.commands.player.playTracks(tracks, index))}
        />
      );
    }
    case "albums":
      return <AlbumGrid key={order} albums={lists?.albums ?? []} header={header} />;
    case "artists":
      return <ArtistGrid key={order} artists={lists?.artists ?? []} header={header} />;
  }
}
