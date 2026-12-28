import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { playlistOrders, type PlaylistWithTracks } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { Icon } from "#components/icon.tsx";
import { MenuButton } from "#components/with-menu.tsx";
import { Button } from "#components/ui/button.tsx";

import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { Missing } from "./group-pages.tsx";
import { ItemPage } from "./item-page.tsx";
import { playlistSearch } from "./library-search.ts";
import { LoadingLine } from "./loading-line.tsx";
import { SortSelect } from "./sort-select.tsx";
import { TrackTable } from "./track-table.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function PlaylistPage() {
  const { t } = useLingui();
  const { playlistId } = useParams({ from: "/library/playlists/$playlistId" });
  const playlist = useMusicLibrary((library) => library.playlist(playlistId));
  const isKnown = useMusicLibrary((library) => library.playlists("name") !== undefined);
  if (playlist) return <ShownPlaylist playlist={playlist} />;
  return (
    <Missing
      name={t`Playlist`}
      intro={t`This playlist isn't in your library.`}
      isKnown={isKnown === true}
    />
  );
}

function ShownPlaylist({ playlist }: { readonly playlist: PlaylistWithTracks }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const navigate = useNavigate();
  const { id, title, owner, coverId, durationSeconds } = playlist;
  const { sort: order = "playlist", reversed = false } = useSearch({
    from: "/library/playlists/$playlistId",
  });
  const tracks = useMusicLibrary((library) => library.playlistTracks(id, order, reversed)) ?? [];
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  const playFrom = (index: number) =>
    core && void run(core.commands.player.playTracks(tracks, index));
  const sort = (sorting: { readonly sort: string; readonly reversed?: boolean }) =>
    void navigate({
      to: "/library/playlists/$playlistId",
      params: { playlistId: id },
      search: playlistSearch(sorting),
      replace: true,
      resetScroll: false,
    });
  return (
    <ItemPage
      name={title}
      coverId={coverId}
      // It is made of the covers of several albums.
      colorless
      intro={owner === undefined ? undefined : t`By ${owner}`}
      wide
      about={
        tracks.length > 0 && (
          <>
            <p className="mt-2 text-body text-muted-foreground">
              <Plural value={tracks.length} one="# Track" other="# Tracks" />
              <span aria-hidden>{` · ${lengthText(durationSeconds)}`}</span>
              <span className="sr-only">{`, ${spokenLength(durationSeconds)}`}</span>
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button size="lg" onClick={() => playFrom(0)}>
                <Icon name="playFill" />
                <Trans>Play</Trans>
              </Button>
              <Button
                size="lg"
                variant="secondary"
                onClick={() => core && void run(core.commands.player.playShuffled(tracks))}
              >
                <Icon name="shuffle" />
                <Trans>Shuffle</Trans>
              </Button>
              <MenuButton
                name={title}
                items={
                  <>
                    <AddToQueueItems tracks={() => tracks} />
                    <AddToPlaylistItem tracks={() => tracks} except={id} />
                  </>
                }
              />
            </div>
          </>
        )
      }
    >
      <LoadingLine />
      {tracks.length > 0 ? (
        <>
          <div className="flex justify-end">
            <SortSelect
              orders={playlistOrders}
              value={order}
              onChange={(chosen) => sort({ sort: chosen })}
            />
          </div>
          <TrackTable
            name={title}
            tracks={tracks}
            sorting={{ order, reversed }}
            onSort={(sorting) => sort({ sort: sorting.order, reversed: sorting.reversed })}
            onPlay={playFrom}
          />
        </>
      ) : (
        isWhole && (
          <p className="text-title text-muted-foreground">
            <Trans>There is nothing in this playlist yet.</Trans>
          </p>
        )
      )}
    </ItemPage>
  );
}
