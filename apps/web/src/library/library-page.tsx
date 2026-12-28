import { Trans, useLingui } from "@lingui/react/macro";
import {
  albumOrders,
  connectedMediums,
  libraryOrders,
  mediumToBrowse,
  trackOrders,
} from "@soundfold/core";
import { libraryHeading } from "@soundfold/text";
import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import { RecentQueuesRow } from "../player/recent-queues.tsx";
import { useCore } from "../player/use-player.ts";
import { useSetting } from "../settings/use-setting.ts";
import { Page } from "../shell/page.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { FavouritesView } from "./favourites-view.tsx";
import { ArtistGrid, GenreGrid } from "./group-grid.tsx";
import {
  oneOf,
  type LibraryView,
  libraryViews,
  type Order,
  useLibrarySearch,
} from "./library-search.ts";
import { LoadingLine } from "./loading-line.tsx";
import { PlaylistGrid } from "./playlist-grid.tsx";
import { SortSelect } from "./sort-select.tsx";
import { TrackTable } from "./track-table.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function LibraryPage() {
  const { t } = useLingui();
  const run = useCommand();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const last = useSetting((state) => state.libraryMedium);
  const mediums = connectedMediums(music.state, spoken.state);
  const medium = mediumToBrowse(mediums, last);
  return (
    <Page name={t`Library`} wide>
      <Tabs
        className="mt-8"
        value={medium}
        onValueChange={(chosen) => {
          const libraryMedium = mediums.find((connected) => connected === chosen);
          if (libraryMedium) void run(settings.change({ libraryMedium }));
        }}
      >
        {/* With one Medium there is nothing to choose. */}
        {mediums.length > 1 && (
          <TabsList aria-label={t`Medium`} className="mb-8">
            {mediums.map((connected) => (
              <TabsTrigger key={connected} value={connected}>
                {libraryHeading(connected)}
              </TabsTrigger>
            ))}
          </TabsList>
        )}
        {mediums.map((connected) => (
          <TabsContent key={connected} value={connected} tabIndex={-1}>
            {connected === "music" ? (
              <Music />
            ) : (
              <p className="text-title text-muted-foreground">
                <Trans>What is on your servers will appear here.</Trans>
              </p>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}

const views: Readonly<Record<LibraryView, () => ReactNode>> = {
  albums: Albums,
  artists: Artists,
  tracks: Tracks,
  playlists: Playlists,
  genres: Genres,
  favourites: FavouritesView,
};

function Music() {
  const { t } = useLingui();
  const [{ view: shown = "albums" }, change] = useLibrarySearch();
  const names: Readonly<Record<LibraryView, string>> = {
    albums: t`Albums`,
    artists: t`Artists`,
    tracks: t`Tracks`,
    playlists: t`Playlists`,
    genres: t`Genres`,
    favourites: t`Favourites`,
  };
  return (
    <>
      <LoadingLine />
      <RecentQueuesRow />
      <Tabs
        className="mt-4"
        value={shown}
        // Each view starts in its usual order.
        onValueChange={(view) => change({ view, sort: undefined, reversed: undefined })}
      >
        <TabsList aria-label={t`View`} className="-mx-3">
          {libraryViews.map((view) => (
            <TabsTrigger key={view} value={view} variant="underline">
              {names[view]}
            </TabsTrigger>
          ))}
        </TabsList>
        {libraryViews.map((view) => {
          const View = views[view];
          return (
            <TabsContent key={view} value={view} tabIndex={-1}>
              <View />
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}

/** A view that has one list: how it is sorted, and what is in it, or that there is nothing. */
function OneList({
  orders,
  isEmpty,
  empty,
  children,
}: {
  readonly orders: ReadonlyArray<Order>;
  readonly isEmpty: boolean;
  readonly empty: ReactNode;
  readonly children: ReactNode;
}) {
  const [{ sort = "name" }, change] = useLibrarySearch();
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  return (
    <>
      <div className="mt-4 flex justify-end">
        <SortSelect
          orders={orders}
          value={sort}
          onChange={(chosen) => change({ sort: chosen, reversed: undefined })}
        />
      </div>
      {isEmpty
        ? isWhole && <p className="mt-6 text-title text-muted-foreground">{empty}</p>
        : children}
    </>
  );
}

function Albums() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(albumOrders, sort) ?? "name";
  const albums = useMusicLibrary((library) => library.albums(order)) ?? [];
  return (
    <OneList orders={albumOrders} isEmpty={albums.length === 0} empty={<NoMusic />}>
      <AlbumGrid albums={albums} />
    </OneList>
  );
}

function Artists() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(libraryOrders, sort) ?? "name";
  const artists = useMusicLibrary((library) => library.artists(order)) ?? [];
  return (
    <OneList orders={libraryOrders} isEmpty={artists.length === 0} empty={<NoMusic />}>
      <ArtistGrid artists={artists} />
    </OneList>
  );
}

function Genres() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(libraryOrders, sort) ?? "name";
  const genres = useMusicLibrary((library) => library.genres(order)) ?? [];
  return (
    <OneList
      orders={libraryOrders}
      isEmpty={genres.length === 0}
      empty={<Trans>None of your albums has a genre.</Trans>}
    >
      <GenreGrid genres={genres} />
    </OneList>
  );
}

function Tracks() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [{ sort, reversed = false }, change] = useLibrarySearch();
  const order = oneOf(trackOrders, sort) ?? "name";
  const tracks = useMusicLibrary((library) => library.tracks(order, reversed)) ?? [];
  return (
    <OneList orders={trackOrders} isEmpty={tracks.length === 0} empty={<NoMusic />}>
      <TrackTable
        name={t`Tracks`}
        tracks={tracks}
        sorting={{ order, reversed }}
        onSort={(sorting) => change({ sort: sorting.order, reversed: sorting.reversed })}
        onPlay={(index) => core && void run(core.commands.player.playTracks(tracks, index))}
      />
    </OneList>
  );
}

function Playlists() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(libraryOrders, sort) ?? "name";
  const playlists = useMusicLibrary((library) => library.playlists(order));
  return (
    <OneList
      orders={libraryOrders}
      isEmpty={!playlists?.length}
      // Nothing is certain until the server has answered.
      empty={playlists && <Trans>There are no playlists on your server yet.</Trans>}
    >
      <PlaylistGrid playlists={playlists ?? []} />
    </OneList>
  );
}

const NoMusic = () => <Trans>There is no music on your server yet.</Trans>;
