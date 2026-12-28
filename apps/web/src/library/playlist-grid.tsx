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

export function PlaylistGrid({
  playlists,
}: {
  readonly playlists: ReadonlyArray<PlaylistWithTracks>;
}) {
  return (
    <CoverGrid items={playlists}>{(playlist) => <PlaylistTile playlist={playlist} />}</CoverGrid>
  );
}

function PlaylistTile({ playlist }: { readonly playlist: PlaylistWithTracks }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const { id, title, owner, coverId, tracks } = playlist;
  const link = (
    <Link to="/library/playlists/$playlistId" params={{ playlistId: id }} className={tileClassName}>
      <LibraryCover coverId={coverId} />
      <span className="mt-3 block pe-8 text-body">{title}</span>
      <span className="block pe-8 text-caption text-muted-foreground">
        <Plural value={tracks.length} one="# Track" other="# Tracks" />
      </span>
      {owner !== undefined && (
        <span className="block pe-8 text-caption text-muted-foreground">
          <Trans>By {owner}</Trans>
        </span>
      )}
    </Link>
  );
  // Nothing can be done with an empty one.
  if (tracks.length === 0) return link;
  return (
    <WithMenu
      name={title}
      className="relative"
      // Beside the text, as for an album.
      buttonClassName="absolute -end-3 top-1 mt-[100%]"
      items={
        <>
          <DropdownMenuItem
            onClick={() => core && void run(core.commands.player.playTracks(tracks, 0))}
          >
            {t`Play`}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => core && void run(core.commands.player.playShuffled(tracks))}
          >
            {t`Shuffle`}
          </DropdownMenuItem>
          <AddToQueueItems tracks={() => tracks} />
          <AddToPlaylistItem tracks={() => tracks} except={id} />
        </>
      }
    >
      {link}
    </WithMenu>
  );
}
