import { useLingui } from "@lingui/react/macro";
import type { DownloadItem, DownloadState, RunningDownloads, Track } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

import type { MenuItem } from "../components/menu.tsx";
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
  const subscribe = downloads?.state.subscribe ?? emptySubscribe;
  const finished = useSyncExternalStore(subscribe, () => downloads?.progress(item)?.finished);
  const total = useSyncExternalStore(subscribe, () => downloads?.progress(item)?.total);
  return finished === undefined || total === undefined ? undefined : { finished, total };
}

/**
 * What the menu and the page of something with Tracks have for its Download. Its Tracks are looked up once
 * it is chosen.
 */
export function useDownloadMenu() {
  const { t } = useLingui();
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  return (item: DownloadItem, tracks: () => ReadonlyArray<Track>) => {
    if (!downloads) return [];
    const add = () =>
      run(
        downloads.add(
          item,
          tracks().map(({ id }) => id),
        ),
      );
    return [
      downloads.progress(item)
        ? { name: t`Remove Download`, onPress: () => void run(downloads.remove(item)) }
        : { name: t`Download`, onPress: () => void add() },
    ] satisfies ReadonlyArray<MenuItem>;
  };
}
