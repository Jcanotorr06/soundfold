import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import * as Result from "effect/Result";
import { useContext } from "react";
import { AccessibilityInfo } from "react-native";

import type { MenuItem } from "../components/menu.tsx";
import { useCommand } from "../use-command.ts";
import { MusicLibraryContext } from "./use-music-library.ts";

/**
 * The menu item that lists the playlists to put Tracks at the end of. Missing without one that the
 * listener can add to. `except` is the playlist whose own menu this is.
 */
export function useAddToPlaylist() {
  const { t } = useLingui();
  const run = useCommand();
  const library = useContext(MusicLibraryContext);
  return (tracks: () => ReadonlyArray<Track>, except?: string): ReadonlyArray<MenuItem> => {
    const add = library?.addToPlaylist;
    const playlists = (library?.playlists("name") ?? []).filter(
      ({ id, editable }) => editable && id !== except,
    );
    if (!add || playlists.length === 0) return [];
    async function addTo(id: string, title: string) {
      if (!add) return;
      const trackIds = tracks().map((track) => track.id);
      const added = await run(add(id, trackIds));
      if (Result.isSuccess(added) && added.success)
        AccessibilityInfo.announceForAccessibility(t`Added to ${title}`);
    }
    return [
      {
        name: t`Add to playlist`,
        items: playlists.map(({ id, title }) => ({
          id,
          name: title,
          onPress: () => void addTo(id, title),
        })),
      },
    ];
  };
}
