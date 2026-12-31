import { Trans, useLingui } from "@lingui/react/macro";
import { libraryOrders, type Track } from "@soundfold/core";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useRef } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { ArtistGrid } from "./group-grid.tsx";
import { oneOf, useLibrarySearch } from "./library-search.ts";
import { SortSelect } from "./sort-select.tsx";
import { TrackRow } from "./track-row.tsx";
import { useMusicLibrary } from "./use-music-library.ts";
import { usePlace } from "./use-place.ts";
import { useSteadyPlace } from "./use-steady-place.ts";

/** What the listener marked with a heart: the Tracks, the albums and the artists, in a list each. */
export function FavouritesView() {
  const { t } = useLingui();
  const [{ list = "tracks", sort }, change] = useLibrarySearch();
  const order = oneOf(libraryOrders, sort) ?? "name";
  const lists = useMusicLibrary((library) => library.favouriteLists(order));
  return (
    <Tabs className="mt-4" value={list} onValueChange={(chosen) => change({ list: chosen })}>
      <div className="flex flex-wrap items-center gap-4">
        <TabsList aria-label={t`Favourites`}>
          <TabsTrigger value="tracks">
            <Trans>Tracks</Trans>
          </TabsTrigger>
          <TabsTrigger value="albums">
            <Trans>Albums</Trans>
          </TabsTrigger>
          <TabsTrigger value="artists">
            <Trans>Artists</Trans>
          </TabsTrigger>
        </TabsList>
        <div className="ms-auto">
          <SortSelect
            orders={libraryOrders}
            value={order}
            onChange={(chosen) => change({ sort: chosen })}
          />
        </div>
      </div>
      <TabsContent value="tracks" tabIndex={-1}>
        {lists?.tracks.length ? (
          <FavouriteTracks tracks={lists.tracks} />
        ) : (
          <NoFavourites>
            <Trans>No favourite Tracks yet.</Trans>
          </NoFavourites>
        )}
      </TabsContent>
      <TabsContent value="albums" tabIndex={-1}>
        {lists?.albums.length ? (
          <AlbumGrid albums={lists.albums} />
        ) : (
          <NoFavourites>
            <Trans>No favourite albums yet.</Trans>
          </NoFavourites>
        )}
      </TabsContent>
      <TabsContent value="artists" tabIndex={-1}>
        {lists?.artists.length ? (
          <ArtistGrid artists={lists.artists} />
        ) : (
          <NoFavourites>
            <Trans>No favourite artists yet.</Trans>
          </NoFavourites>
        )}
      </TabsContent>
    </Tabs>
  );
}

/** Says so once it is certain. */
function NoFavourites({ children }: { readonly children: ReactNode }) {
  const isKnown = useMusicLibrary(
    (library) =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined,
  );
  return isKnown && <p className="mt-6 text-muted-foreground">{children}</p>;
}

function FavouriteTracks({ tracks }: { readonly tracks: ReadonlyArray<Track> }) {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is a compiler directive.
  "use no memo";

  const core = useCore();
  const run = useCommand();
  const list = useRef<HTMLUListElement>(null);
  const { top } = usePlace(list);
  // oxlint-disable-next-line react/incompatible-library -- The directive above handles the virtualizer.
  const virtual = useWindowVirtualizer({
    count: tracks.length,
    estimateSize: () => 60,
    scrollMargin: top,
    getItemKey: (index) => tracks[index]?.id ?? index,
  });
  useSteadyPlace(virtual, { items: tracks, keyOf: ({ id }) => id, columns: 1, top });
  const rows = virtual.getVirtualItems();
  const first = rows[0];
  const last = rows.at(-1);
  return (
    <ul
      ref={list}
      className="mt-4 pt-(--above) pb-(--below)"
      style={{
        "--above": `${first ? first.start - top : 0}px`,
        "--below": `${last ? virtual.getTotalSize() + top - last.end : 0}px`,
      }}
    >
      {rows.map(({ index, key }) => {
        const track = tracks[index];
        return (
          track && (
            <TrackRow
              key={key}
              track={track}
              showNumber={false}
              measure={virtual.measureElement}
              rowIndex={index}
              rowCount={tracks.length}
              onPlay={() => core && void run(core.commands.player.playTracks(tracks, index))}
            />
          )
        );
      })}
    </ul>
  );
}
