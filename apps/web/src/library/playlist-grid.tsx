import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { PlaylistWithTracks } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function PlaylistGrid({
  playlists,
}: {
  readonly playlists: ReadonlyArray<PlaylistWithTracks>;
}) {
  return (
    <CoverGrid items={playlists}>{(playlist) => <PlaylistTile playlist={playlist} />}</CoverGrid>
  );
}

/** Not for an empty one, because nothing can be done with that. */
export function PlaylistMenuItems({
  playlist: { id, tracks },
}: {
  readonly playlist: PlaylistWithTracks;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  return (
    <>
      <DropdownMenuItem
        onClick={() => core && void run(core.commands.player.playTracks(tracks, 0))}
      >
        {t`Play`}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => core && void run(core.commands.player.playShuffled(tracks))}>
        {t`Shuffle`}
      </DropdownMenuItem>
      <AddToQueueItems tracks={() => tracks} />
      <AddToPlaylistItem tracks={() => tracks} except={id} />
    </>
  );
}

export function PlaylistTile({ playlist }: { readonly playlist: PlaylistWithTracks }) {
  const { id, title, owner, coverId, trackCount, tracks } = playlist;
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  const link = (
    <Link to="/library/playlists/$playlistId" params={{ playlistId: id }} className={tileClassName}>
      <LibraryCover coverId={coverId} />
      <span className="mt-3 block pe-8 text-body">{title}</span>
      <span className="block pe-8 text-caption text-muted-foreground">
        {/* Its Tracks may still arrive with the library. */}
        <Plural value={isWhole ? tracks.length : trackCount} one="# Track" other="# Tracks" />
      </span>
      {owner !== undefined && (
        <span className="block pe-8 text-caption text-muted-foreground">
          <Trans>By {owner}</Trans>
        </span>
      )}
    </Link>
  );
  if (tracks.length === 0) return link;
  return (
    <WithMenu
      name={title}
      className="relative"
      belowCover
      items={<PlaylistMenuItems playlist={playlist} />}
    >
      {link}
    </WithMenu>
  );
}
