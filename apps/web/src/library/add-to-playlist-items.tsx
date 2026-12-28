import { useLingui } from "@lingui/react/macro";
import type { PlaylistWithTracks, Track } from "@soundfold/core";
import * as Result from "effect/Result";

import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "#components/ui/dropdown-menu.tsx";

import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";
import { useMusicLibrary } from "./use-music-library.ts";

/** The playlists that the listener can add to. */
export function useEditablePlaylists() {
  const playlists = useMusicLibrary((library) => library.playlists("name")) ?? [];
  return playlists.filter(({ editable }) => editable);
}

/** One for each playlist, which puts the Tracks at its end. */
export function PlaylistItems({
  playlists,
  tracks,
}: {
  readonly playlists: ReadonlyArray<PlaylistWithTracks>;
  /** Looked up once one is chosen. */
  readonly tracks: () => ReadonlyArray<Track>;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const add = useMusicLibrary((library) => library.addToPlaylist);
  async function addTo({ id, title }: PlaylistWithTracks) {
    if (!add) return;
    const trackIds = tracks().map((track) => track.id);
    const added = await run(add(id, trackIds));
    if (Result.isSuccess(added) && added.success) announce(t`Added to ${title}`);
  }
  return playlists.map((playlist) => (
    <DropdownMenuItem key={playlist.id} onClick={() => void addTo(playlist)}>
      {playlist.title}
    </DropdownMenuItem>
  ));
}

/** Opens the list of playlists. Missing without one to add to. */
export function AddToPlaylistItem({
  tracks,
  except,
}: {
  readonly tracks: () => ReadonlyArray<Track>;
  /** The playlist whose own menu this is. */
  readonly except?: string;
}) {
  const { t } = useLingui();
  const playlists = useEditablePlaylists().filter(({ id }) => id !== except);
  if (playlists.length === 0) return null;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{t`Add to playlist`}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <PlaylistItems playlists={playlists} tracks={tracks} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
