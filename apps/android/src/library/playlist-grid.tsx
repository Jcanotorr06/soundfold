import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { PlaylistWithTracks } from "@soundfold/core";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import { Pressable } from "react-native";

import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Name } from "../components/text.tsx";
import { useDownloadMenu } from "../downloads/use-downloads.ts";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { CoverGrid } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useDownloadedOnly, useFilterParam, useRunningLibrary } from "./use-library.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function PlaylistGrid({
  playlists,
  header,
}: {
  readonly playlists: ReadonlyArray<PlaylistWithTracks>;
  readonly header: ReactElement;
}) {
  return (
    <CoverGrid items={playlists} header={header}>
      {(playlist) => <PlaylistTile playlist={playlist} />}
    </CoverGrid>
  );
}

/** What the menu of a playlist holds, once it opens. Nothing can be done with an empty one. */
export function usePlaylistMenu() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const download = useDownloadMenu();
  const library = useRunningLibrary("music");
  return ({ id, tracks }: PlaylistWithTracks): ReadonlyArray<MenuItem> => [
    {
      name: t`Play`,
      onPress: () => core && void run(core.commands.player.playTracks(tracks, 0)),
    },
    {
      name: t`Shuffle`,
      onPress: () => core && void run(core.commands.player.playShuffled(tracks)),
    },
    ...addToQueue(() => tracks),
    ...addToPlaylist(() => tracks, id),
    // All of it, also where only a part is shown.
    ...download({ kind: "playlist", id }, () => library?.playlist(id)?.tracks ?? tracks),
  ];
}

export function PlaylistTile({ playlist }: { readonly playlist: PlaylistWithTracks }) {
  const { id, title, owner, coverId, trackCount, tracks } = playlist;
  const { t } = useLingui();
  const router = useRouter();
  const filter = useFilterParam();
  const menu = usePlaylistMenu();
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  const downloadedOnly = useDownloadedOnly();
  const facts = [
    // Its Tracks may still arrive with the library.
    plural(isWhole || downloadedOnly ? tracks.length : trackCount, {
      one: "# Track",
      other: "# Tracks",
    }),
    ...(owner === undefined ? [] : [t`By ${owner}`]),
  ];
  const link = (openMenu?: () => void) => (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[title, ...facts].join(", ")}
      className="active:opacity-80"
      onPress={() =>
        router.push({ pathname: "/library/playlists/[id]", params: { id, ...filter } })
      }
      onLongPress={openMenu}
    >
      <LibraryCover coverId={coverId} />
      <Name className="mt-3 pe-9 text-body text-foreground">{title}</Name>
      {facts.map((fact) => (
        <Name key={fact} className="text-caption text-muted-foreground">
          {fact}
        </Name>
      ))}
    </Pressable>
  );
  if (tracks.length === 0) return link();
  return (
    <WithMenu name={title} items={() => menu(playlist)} className="relative" belowCover>
      {link}
    </WithMenu>
  );
}
