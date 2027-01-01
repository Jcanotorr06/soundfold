import { useLingui } from "@lingui/react/macro";
import type { DownloadState, RunningDownloads, Track } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { useCommand } from "../use-command.ts";

export const DownloadsContext = createContext<RunningDownloads | undefined>(undefined);

const emptySubscribe = () => () => {};

/** How far the Download of a Track is, or nothing without one. */
export function useDownloadState(trackId: string): DownloadState | undefined {
  const state = useContext(DownloadsContext)?.state;
  return useSyncExternalStore(state?.subscribe ?? emptySubscribe, () =>
    state?.getState().get(trackId),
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

/** What the menu of a Track has for its Download. */
export function useDownloadMenu() {
  const { t } = useLingui();
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  return ({ id }: Track): ReadonlyArray<MenuItem> => {
    if (!downloads) return [];
    return [
      downloads.state.getState().has(id)
        ? { name: t`Remove Download`, onPress: () => void run(downloads.remove(id)) }
        : { name: t`Download`, onPress: () => void run(downloads.add(id)) },
    ];
  };
}
