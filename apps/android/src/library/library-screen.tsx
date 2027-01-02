import { useLingui } from "@lingui/react/macro";
import {
  type AlbumOrder,
  albumOrders,
  connectedMediums,
  libraryOrders,
  mediumToBrowse,
  sourceKindOf,
} from "@soundfold/core";
import { type ReactNode, useRef, useState } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { RecentQueuesRow } from "../playback/recent-queues.tsx";
import { useCore } from "../playback/use-player.ts";
import { useSetting } from "../settings/use-setting.ts";
import { Screen } from "../shell/screen.tsx";
import { PullToRefresh } from "../sources/pull-to-refresh.tsx";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { Books } from "./books.tsx";
import { ChoiceRow, mediumOption } from "./choice-row.tsx";
import { Favourites } from "./favourites.tsx";
import { ArtistGrid, GenreGrid } from "./group-grid.tsx";
import { LibraryTop, SortRow, ViewHeader, type ViewProps } from "./library-views.tsx";
import { PlaylistGrid } from "./playlist-grid.tsx";
import { Shows } from "./shows.tsx";
import { TrackList } from "./track-list.tsx";
import { useShownLibrary } from "./use-library.ts";

export function LibraryScreen() {
  const { t } = useLingui();
  const run = useCommand();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const last = useSetting((state) => state.libraryMedium);
  const mediums = connectedMediums(music.state, spoken.state);
  const medium = mediumToBrowse(mediums, last);
  const scrolledRef = useRef(0);
  // With one Medium there is nothing to choose.
  const choice = mediums.length > 1 && (
    <View className="mt-8">
      <ChoiceRow
        name={t`Medium`}
        testID="mediums"
        value={medium}
        options={mediums.map(mediumOption)}
        scrolledRef={scrolledRef}
        onChange={(libraryMedium) => void run(settings.change({ libraryMedium }))}
      />
    </View>
  );
  const heading = (
    <>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {t`Library`}
      </Text>
      {choice}
      {medium && <SourceLibraryStatus kind={sourceKindOf(medium)} />}
    </>
  );
  if (medium)
    return (
      // Another Medium can have another Source, which isn't being refreshed.
      <PullToRefresh key={sourceKindOf(medium)} kind={sourceKindOf(medium)}>
        {medium === "music" ? (
          <Music>{heading}</Music>
        ) : medium === "audiobook" ? (
          <Books>{heading}</Books>
        ) : (
          <Shows>{heading}</Shows>
        )}
      </PullToRefresh>
    );
  return (
    <Screen heading={t`Library`}>
      {choice}
      <Text className="mt-8 text-title text-muted-foreground">
        {t`What is on your servers will appear here.`}
      </Text>
    </Screen>
  );
}

type LibraryView = "albums" | "artists" | "tracks" | "playlists" | "genres" | "favourites";

function Music({ children }: { readonly children: ReactNode }) {
  const { t } = useLingui();
  const [view, setView] = useState<LibraryView>("albums");
  const [order, setOrder] = useState<AlbumOrder>("name");
  const scrolledRef = useRef(0);
  // Only albums have a year of their own.
  const shared = order === "year" ? "name" : order;
  const top = (
    <LibraryTop
      heading={children}
      row={<RecentQueuesRow />}
      view={view}
      views={[
        { value: "albums", label: t`Albums` },
        { value: "artists", label: t`Artists` },
        { value: "tracks", label: t`Tracks` },
        { value: "playlists", label: t`Playlists` },
        { value: "genres", label: t`Genres` },
        { value: "favourites", label: t`Favourites` },
      ]}
      scrolledRef={scrolledRef}
      onChange={(chosen) => {
        setView(chosen);
        // Each view starts in its usual order.
        setOrder("name");
      }}
    />
  );
  const sorting = {
    orders: view === "albums" ? albumOrders : libraryOrders,
    order,
    onChange: setOrder,
  };
  const sort = <SortRow {...sorting} />;
  const header = (
    <>
      {top}
      {sort}
    </>
  );
  // Another order starts at its top.
  switch (view) {
    case "albums":
      return <Albums key={order} order={order} header={header} />;
    case "artists":
      return <Artists key={order} order={shared} header={header} />;
    case "tracks":
      return <Tracks key={order} order={shared} header={header} />;
    case "playlists":
      return <Playlists key={order} order={shared} header={header} />;
    case "genres":
      return <Genres key={order} order={shared} header={header} />;
    case "favourites":
      return <Favourites order={shared} top={top} sort={sort} />;
  }
}

function Albums({ order, header }: ViewProps<AlbumOrder>) {
  const { t } = useLingui();
  const albums = useShownLibrary("music", (library) => library.albums(order)) ?? [];
  return (
    <AlbumGrid
      albums={albums}
      header={
        <ViewHeader
          above={header}
          isEmpty={albums.length === 0}
          empty={t`There is no music on your server yet.`}
        />
      }
    />
  );
}

function Artists({ order, header }: ViewProps) {
  const { t } = useLingui();
  const artists = useShownLibrary("music", (library) => library.artists(order)) ?? [];
  return (
    <ArtistGrid
      artists={artists}
      header={
        <ViewHeader
          above={header}
          isEmpty={artists.length === 0}
          empty={t`There is no music on your server yet.`}
        />
      }
    />
  );
}

function Genres({ order, header }: ViewProps) {
  const { t } = useLingui();
  const genres = useShownLibrary("music", (library) => library.genres(order)) ?? [];
  return (
    <GenreGrid
      genres={genres}
      header={
        <ViewHeader
          above={header}
          isEmpty={genres.length === 0}
          empty={t`None of your albums has a genre.`}
        />
      }
    />
  );
}

function Playlists({ order, header }: ViewProps) {
  const { t } = useLingui();
  const playlists = useShownLibrary("music", (library) => library.playlists(order));
  return (
    <PlaylistGrid
      playlists={playlists ?? []}
      header={
        <ViewHeader
          above={header}
          // Nothing is certain until the server has answered.
          isEmpty={playlists?.length === 0}
          empty={t`There are no playlists on your server yet.`}
        />
      }
    />
  );
}

function Tracks({ order, header }: ViewProps) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const tracks = useShownLibrary("music", (library) => library.tracks(order)) ?? [];
  return (
    <TrackList
      tracks={tracks}
      header={
        <ViewHeader
          above={header}
          isEmpty={tracks.length === 0}
          empty={t`There is no music on your server yet.`}
        />
      }
      onPlay={(index) => core && void run(core.commands.player.playTracks(tracks, index))}
    />
  );
}
