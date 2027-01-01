import { useLingui } from "@lingui/react/macro";
import type { DownloadItem, DownloadState, RunningDownloads, Track } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useCommand } from "../use-command.ts";

export const DownloadsContext = createContext<RunningDownloads | undefined>(undefined);

const emptySubscribe = () => () => {};

/** How far the Download of a Track is, or nothing without one. */
export function useDownloadState(trackId: string): DownloadState | undefined {
  const state = useContext(DownloadsContext)?.state;
  return useSyncExternalStore(state?.subscribe ?? emptySubscribe, () =>
    state?.getState().tracks.get(trackId),
  );
}

/** How a screen reader says it, at the end of what it says of a Track. */
export function useDownloadWords(trackId: string) {
  const { t } = useLingui();
  const state = useDownloadState(trackId);
  switch (state) {
    case "waiting":
      return t`Waiting to Download`;
    case "under-way":
      return t`Downloading`;
    case "downloaded":
      return t`Downloaded`;
    case undefined:
      return undefined;
  }
}

/** How much of an album or a playlist is on the phone, or nothing without a Download of its own. */
export function useDownloadProgress(item: DownloadItem) {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(downloads?.state.subscribe ?? emptySubscribe, () =>
    downloads?.progress(item),
  );
}

/**
 * What can be done with the Download of something with Tracks. They are looked up once `add` is called.
 * Until the whole library has arrived the first time, an album or a playlist can lack some of its Tracks.
 */
export function useDownloadActions() {
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  return (item: DownloadItem, tracks: () => ReadonlyArray<Track>) =>
    downloads && {
      canAdd: isWhole === true || item.kind === "track",
      add: () => {
        const ids = tracks().map(({ id }) => id);
        void run(downloads.add(item, ids));
      },
      remove: () => void run(downloads.remove(item)),
    };
}

/** What a menu has for the Download of a Track, an album or a playlist, once it opens. */
export function useDownloadMenu() {
  const { t } = useLingui();
  const downloads = useContext(DownloadsContext);
  const actionsOf = useDownloadActions();
  return (item: DownloadItem, tracks: () => ReadonlyArray<Track>): ReadonlyArray<MenuItem> => {
    const actions = actionsOf(item, tracks);
    if (!actions) return [];
    if (downloads?.progress(item)) return [{ name: t`Remove Download`, onPress: actions.remove }];
    return actions.canAdd ? [{ name: t`Download`, onPress: actions.add }] : [];
  };
}
