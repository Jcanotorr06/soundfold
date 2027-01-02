import { useLingui } from "@lingui/react/macro";
import type {
  Book,
  DownloadItem,
  DownloadState,
  EpisodeInShow,
  RunningDownloads,
  Track,
} from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useCommand } from "../use-command.ts";

export const DownloadsContext = createContext<RunningDownloads | undefined>(undefined);

const emptySubscribe = () => () => {};

/** Something with Tracks, or one of them. */
export type TracksItem = Parameters<RunningDownloads["add"]>[0];
type Spoken = Book | EpisodeInShow;
export const itemOf = (spoken: Spoken) =>
  ({ kind: "showId" in spoken ? "episode" : "book", id: spoken.id }) as const;

/** How far the Download of a Track is, or nothing without one. */
export function useDownloadState(trackId: string): DownloadState | undefined {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(downloads?.subscribe ?? emptySubscribe, () =>
    downloads?.trackState(trackId),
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

/** How much of something is on the phone, or nothing without a Download of its own. */
export function useDownloadProgress(item: DownloadItem) {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(downloads?.subscribe ?? emptySubscribe, () =>
    downloads?.progress(item),
  );
}

/** What can be done with the Download of something. `add` is missing while it can't be Downloaded. */
export interface DownloadActions {
  readonly add?: () => void;
  readonly remove: () => void;
}

/**
 * For a Track, an album or a playlist. Its Tracks are looked up once `add` is called. Until the whole
 * library has arrived the first time, an album or a playlist can lack some of them.
 */
export function useTrackDownloads() {
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  return (item: TracksItem, tracks: () => ReadonlyArray<Track>): DownloadActions | undefined =>
    downloads && {
      ...((isWhole === true || item.kind === "track") && {
        add: () => {
          const ids = tracks().map(({ id }) => id);
          void run(downloads.add(item, ids));
        },
      }),
      remove: () => void run(downloads.remove(item)),
    };
}

/** For a Book or an Episode. */
export function useSpokenDownloads() {
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  return (spoken: Spoken): DownloadActions | undefined =>
    downloads && {
      ...(downloads.canKeep(spoken) === true && {
        add: () => void run(downloads.addSpoken(spoken)),
      }),
      remove: () => void run(downloads.remove(itemOf(spoken))),
    };
}

/** Whether the phone can't play it as it is, so that it only streams. */
export const useOnlyStreams = (spoken: Spoken) =>
  useContext(DownloadsContext)?.canKeep(spoken) === false;

function useMenuItem() {
  const { t } = useLingui();
  const downloads = useContext(DownloadsContext);
  return (item: DownloadItem, actions: DownloadActions | undefined): ReadonlyArray<MenuItem> => {
    if (!actions) return [];
    if (downloads?.progress(item)) return [{ name: t`Remove Download`, onPress: actions.remove }];
    return actions.add ? [{ name: t`Download`, onPress: actions.add }] : [];
  };
}

/** What a menu has for the Download of a Track, an album or a playlist, once it opens. */
export function useDownloadMenu() {
  const menuItem = useMenuItem();
  const actionsOf = useTrackDownloads();
  return (item: TracksItem, tracks: () => ReadonlyArray<Track>) =>
    menuItem(item, actionsOf(item, tracks));
}

/** The same for a Book or an Episode. */
export function useSpokenDownloadMenu() {
  const menuItem = useMenuItem();
  const actionsOf = useSpokenDownloads();
  return (spoken: Spoken) => menuItem(itemOf(spoken), actionsOf(spoken));
}
