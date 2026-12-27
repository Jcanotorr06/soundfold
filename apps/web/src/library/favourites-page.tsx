import { Trans, useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState } from "react";

import { buttonVariants } from "#components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import { useCore } from "../player/use-player.ts";
import { Page } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { AlbumGrid } from "./album-grid.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { TrackRow } from "./track-row.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function FavouritesPage() {
  const { t } = useLingui();
  const lists = useMusicLibrary((library) => library.favouriteLists());
  const ready = useMusicLibrary(
    (library) =>
      library.state.getState().status === "whole" &&
      library.favourites?.state.getState() !== undefined,
  );
  return (
    <Page name={t`Favourites`} wide>
      <Link to="/library" className={buttonVariants({ variant: "ghost" })}>
        <Trans>Go to Library</Trans>
      </Link>
      <div className="mt-4">
        <LoadingLine />
      </div>
      <Tabs defaultValue="tracks" className="mt-4">
        <TabsList aria-label={t`Favourites`}>
          <TabsTrigger value="tracks">
            <Trans>Tracks</Trans>
          </TabsTrigger>
          <TabsTrigger value="albums">
            <Trans>Albums</Trans>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="tracks">
          {lists?.tracks.length ? (
            <FavouriteTracks tracks={lists.tracks} />
          ) : (
            ready && (
              <p className="mt-6 text-muted-foreground">
                <Trans>No favourite Tracks yet.</Trans>
              </p>
            )
          )}
        </TabsContent>
        <TabsContent value="albums">
          {lists?.albums.length ? (
            <AlbumGrid albums={lists.albums} />
          ) : (
            ready && (
              <p className="mt-6 text-muted-foreground">
                <Trans>No favourite albums yet.</Trans>
              </p>
            )
          )}
        </TabsContent>
      </Tabs>
    </Page>
  );
}

function FavouriteTracks({ tracks }: { readonly tracks: ReadonlyArray<Track> }) {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is a compiler directive.
  "use no memo";

  const core = useCore();
  const run = useCommand();
  const list = useRef<HTMLUListElement>(null);
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const element = list.current;
    if (element) setTop(element.getBoundingClientRect().top + scrollY);
  }, []);
  // oxlint-disable-next-line react/incompatible-library -- The directive above handles the virtualizer.
  const virtual = useWindowVirtualizer({
    count: tracks.length,
    estimateSize: () => 60,
    scrollMargin: top,
    getItemKey: (index) => tracks[index]?.id ?? index,
  });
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
              onPlay={() => core && void run(core.commands.player.playFavourites(tracks, index))}
            />
          )
        );
      })}
    </ul>
  );
}
