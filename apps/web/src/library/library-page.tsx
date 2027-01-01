import { Trans, useLingui } from "@lingui/react/macro";
import {
  albumOrders,
  connectedMediums,
  libraryOrders,
  type Medium,
  mediumToBrowse,
  sourceKindOf,
  trackOrders,
} from "@soundfold/core";
import { useEffect, useEffectEvent } from "react";

import { Tabs, TabsContent, TabsList } from "#components/ui/tabs.tsx";

import { RecentQueuesRow } from "../player/recent-queues.tsx";
import { useCore } from "../player/use-player.ts";
import { useSetting } from "../settings/use-setting.ts";
import { Page } from "../shell/page.tsx";
import { RefreshButton } from "../sources/refresh-button.tsx";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { Books } from "./books-view.tsx";
import { FavouritesView } from "./favourites-view.tsx";
import { ArtistGrid, GenreGrid } from "./group-grid.tsx";
import { libraryViews, oneOf, useLibrarySearch } from "./library-search.ts";
import { OneList, ViewTabs } from "./library-views.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MediumTab } from "./medium-tab.tsx";
import { PlaylistGrid } from "./playlist-grid.tsx";
import { Shows } from "./shows-view.tsx";
import { TrackTable } from "./track-table.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function LibraryPage() {
  const { t } = useLingui();
  const run = useCommand();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const last = useSetting((state) => state.libraryMedium);
  const [{ medium: asked }, change] = useLibrarySearch();
  const mediums = connectedMediums(music.state, spoken.state);
  const medium = oneOf(mediums, asked) ?? mediumToBrowse(mediums, last);
  const hasChoice = mediums.length > 1;

  // Going back can lead to another Medium than the last one, so the address says which one it was.
  const keepMedium = useEffectEvent((shown: Medium, inAddress: Medium | undefined) => {
    if (inAddress === undefined) change({ medium: shown });
    else if (inAddress === shown && last !== shown)
      void run(settings.change({ libraryMedium: shown }));
  });
  useEffect(() => {
    if (hasChoice && medium !== undefined) keepMedium(medium, asked);
  }, [hasChoice, medium, asked]);
  return (
    <Page name={t`Library`} wide action={medium && <RefreshButton kind={sourceKindOf(medium)} />}>
      <Tabs
        className="mt-8"
        value={medium}
        onValueChange={(chosen) =>
          change({ medium: chosen, view: undefined, sort: undefined, reversed: undefined })
        }
      >
        {/* With one Medium there is nothing to choose. */}
        {hasChoice && (
          <TabsList aria-label={t`Medium`} className="mb-8">
            {mediums.map((connected) => (
              <MediumTab key={connected} medium={connected} isChosen={connected === medium} />
            ))}
          </TabsList>
        )}
        {mediums.map((connected) => (
          <TabsContent key={connected} value={connected} tabIndex={-1}>
            <SourceLibraryStatus kind={sourceKindOf(connected)} />
            {connected === "music" ? <Music /> : connected === "audiobook" ? <Books /> : <Shows />}
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}

function Music() {
  const { t } = useLingui();
  const [{ view }] = useLibrarySearch();
  return (
    <>
      <LoadingLine />
      <RecentQueuesRow />
      <ViewTabs
        shown={oneOf(libraryViews, view) ?? "albums"}
        views={[
          { view: "albums", name: t`Albums`, Content: Albums },
          { view: "artists", name: t`Artists`, Content: Artists },
          { view: "tracks", name: t`Tracks`, Content: Tracks },
          { view: "playlists", name: t`Playlists`, Content: Playlists },
          { view: "genres", name: t`Genres`, Content: Genres },
          { view: "favourites", name: t`Favourites`, Content: FavouritesView },
        ]}
      />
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
