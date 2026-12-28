import { useLingui } from "@lingui/react/macro";
import {
  type AlbumOrder,
  albumOrders,
  connectedMediums,
  type LibraryOrder,
  libraryOrders,
  mediumToBrowse,
} from "@soundfold/core";
import { libraryHeading } from "@soundfold/text";
import { type ReactElement, type ReactNode, useState } from "react";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { RecentQueuesRow } from "../playback/recent-queues.tsx";
import { useCore } from "../playback/use-player.ts";
import { useSetting } from "../settings/use-setting.ts";
import { Screen } from "../shell/screen.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { Favourites } from "./favourites.tsx";
import { ArtistGrid, GenreGrid } from "./group-grid.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { PlaylistGrid } from "./playlist-grid.tsx";
import { TrackList } from "./track-list.tsx";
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
    <Music>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {t`Library`}
      </Text>
      {choice}
    </Music>
  );
}

type LibraryView = "albums" | "artists" | "tracks" | "playlists" | "genres" | "favourites";

/** What each view gets: its order, and what is above its list and scrolls with it. */
interface ViewProps<Order = LibraryOrder> {
  readonly order: Order;
  readonly header: ReactElement;
}

function Music({ children }: { readonly children: ReactNode }) {
  const { t } = useLingui();
  const [view, setView] = useState<LibraryView>("albums");
  const [order, setOrder] = useState<AlbumOrder>("name");
  // Only albums have a year of their own.
  const shared = order === "year" ? "name" : order;
  const orders = view === "albums" ? albumOrders : libraryOrders;
  const names: Readonly<Record<AlbumOrder, string>> = {
    name: t`Name`,
    year: t`Year`,
    "recently-added": t`Recently added`,
    "recently-played": t`Recently played`,
  };
  const top = (
    <View className="px-gutter pt-safe-offset-16 pb-4">
      {children}
      <View className="mt-8">
        <LoadingLine />
        <RecentQueuesRow />
        <ChoiceRow
          name={t`View`}
          kind="tab"
          look="underline"
          value={view}
          options={[
            { value: "albums", label: t`Albums` },
            { value: "artists", label: t`Artists` },
            { value: "tracks", label: t`Tracks` },
            { value: "playlists", label: t`Playlists` },
            { value: "genres", label: t`Genres` },
            { value: "favourites", label: t`Favourites` },
          ]}
          onChange={(chosen) => {
            setView(chosen);
            // Each view starts in its usual order.
            setOrder("name");
          }}
        />
      </View>
    </View>
  );
  const sort = (
    <View className="px-gutter pb-6">
      <ChoiceRow
        name={t`Sort by`}
        kind="radio"
        value={order}
        options={orders.map((one) => ({ value: one, label: names[one] }))}
        onChange={setOrder}
      />
    </View>
  );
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
  const albums = useMusicLibrary((library) => library.albums(order)) ?? [];
  return (
    <AlbumGrid
      albums={albums}
      header={
        <Header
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
  const artists = useMusicLibrary((library) => library.artists(order)) ?? [];
  return (
    <ArtistGrid
      artists={artists}
      header={
        <Header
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
  const genres = useMusicLibrary((library) => library.genres(order)) ?? [];
  return (
    <GenreGrid
      genres={genres}
      header={
        <Header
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
  const playlists = useMusicLibrary((library) => library.playlists(order));
  return (
    <PlaylistGrid
      playlists={playlists ?? []}
      header={
        <Header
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
  const tracks = useMusicLibrary((library) => library.tracks(order)) ?? [];
  return (
    <TrackList
      tracks={tracks}
      header={
        <Header
          above={header}
          isEmpty={tracks.length === 0}
          empty={t`There is no music on your server yet.`}
        />
      }
      onPlay={(index) => core && void run(core.commands.player.playTracks(tracks, index))}
    />
  );
}

/** What is above a view, which says so once it is certain that there is nothing in it. */
function Header({
  above,
  isEmpty,
  empty,
}: {
  readonly above: ReactElement;
  readonly isEmpty: boolean;
  readonly empty: string;
}) {
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  return (
    <>
      {above}
      {isEmpty && isWhole && (
        <Text className="px-gutter text-title text-muted-foreground">{empty}</Text>
      )}
    </>
  );
}
