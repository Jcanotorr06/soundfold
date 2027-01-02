import { useLingui } from "@lingui/react/macro";
import {
  type Book,
  type DownloadItem,
  type DownloadState,
  type EpisodeInShow,
  mediumOfKind,
  type RunningDownloads,
  type SourceKind,
  sourceKindOf,
  type Track,
} from "@soundfold/core";
import { sizeText, sourceName } from "@soundfold/text";
import { createContext, useContext, useSyncExternalStore } from "react";

import type { MenuItem } from "../components/menu.tsx";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useCommand } from "../use-command.ts";

export const DownloadsContext = createContext<RunningDownloads | undefined>(undefined);

const emptySubscribe = () => () => {};
const noDownloads: ReadonlyArray<DownloadItem> = [];
const noIds: ReadonlySet<string> = new Set();

export const useDownloads = () => useContext(DownloadsContext);

/** Something with Tracks, or one of them. */
export type TracksItem = Parameters<RunningDownloads["add"]>[0];
type Spoken = Book | EpisodeInShow;
export const itemOf = (spoken: Spoken) =>
  ({ kind: "showId" in spoken ? "episode" : "book", id: spoken.id }) as const;

/** What is heard by itself, unlike an album or a playlist. */
type HeardKind = Parameters<RunningDownloads["downloadedIds"]>[0];
export interface HeardItem {
  readonly kind: HeardKind;
  readonly id: string;
}

/** All of a kind that is whole on the phone. It is the same list until something joins or leaves it. */
export function useDownloadedIds(kind: HeardKind): ReadonlySet<string> {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(
    downloads?.subscribe ?? emptySubscribe,
    () => downloads?.downloadedIds(kind) ?? noIds,
  );
}

/** How far its Download is, or nothing without one. A Track can also be there with an album or a playlist. */
export function useDownloadState({ kind, id }: HeardItem): DownloadState | undefined {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(downloads?.subscribe ?? emptySubscribe, () =>
    kind === "track" ? downloads?.trackState(id) : downloads?.progress({ kind, id })?.state,
  );
}

/** How a screen reader says it, at the end of what it says of the item. */
export function useDownloadWords(item: HeardItem) {
  const { t } = useLingui();
  const state = useDownloadState(item);
  switch (state) {
    case "waiting":
      return t`Waiting to Download`;
    case "under-way":
      return t`Downloading`;
    case "retrying":
      return t`Retrying the Download`;
    case "failed":
      return t`Download failed`;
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

/** Whether the new Episodes of a Show are Downloaded by themselves, and a way to change that. */
export function useAutomaticDownloads(showId: string) {
  const run = useCommand();
  const downloads = useContext(DownloadsContext);
  const isOn = useSyncExternalStore(
    downloads?.subscribe ?? emptySubscribe,
    () => downloads?.isAutomatic(showId) ?? false,
  );
  return downloads && { isOn, toggle: () => void run(downloads.setAutomatic(showId, !isOn)) };
}

/** What isn't all on the phone yet, and may never be. */
export function useUnfinishedDownloads(): ReadonlyArray<DownloadItem> {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(
    downloads?.subscribe ?? emptySubscribe,
    () => downloads?.unfinished() ?? noDownloads,
  );
}

/** How many Downloads there are from a Source, unfinished ones included. */
export function useDownloadCount(kind: SourceKind): number {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(
    downloads?.subscribe ?? emptySubscribe,
    () => downloads?.countOf(kind) ?? 0,
  );
}

/** How much space Downloads take, rounded as it is shown, so that not each part that arrives counts. */
export function useSpaceUsed(): string | undefined {
  const downloads = useContext(DownloadsContext);
  return useSyncExternalStore(
    downloads?.room.subscribe ?? emptySubscribe,
    () => downloads && sizeText(downloads.room.getState().usedBytes),
  );
}

/** The state of something's Download in words, the same on its page and on the Downloads page. */
export function useProgressWords(item: DownloadItem): string | undefined {
  const { t, i18n } = useLingui();
  const progress = useDownloadProgress(item);
  if (!progress) return undefined;
  const { finished, total, percent, state, waitsFor, missing, isGone } = progress;
  if (state === "downloaded") return t`Downloaded`;
  if (state === "retrying") return t`Retrying…`;
  if (state === "failed")
    return isGone
      ? t`Failed: your server doesn't have the files`
      : t`Failed after several attempts`;
  if (missing) {
    const size = sizeText(missing.bytes);
    return missing.of === "limit"
      ? t`Waiting: free at least ${size} of Downloads, or raise the storage limit`
      : t`Waiting: free at least ${size} on this phone`;
  }
  if (waitsFor === "wifi") return t`Waiting for Wi-Fi`;
  if (waitsFor === "network") return t`Waiting for a connection`;
  const server = sourceName(sourceKindOf(mediumOfKind[item.kind]));
  if (waitsFor === "sign-in") return t`Waiting: sign in to ${server} again`;
  if (waitsFor === "source") return t`Waiting: can't reach ${server}`;
  if (state === "waiting" && finished === 0 && !percent) return t`Waiting to Download`;
  if (percent !== undefined) {
    const share = i18n.number(percent / 100, { style: "percent" });
    return t`Downloaded ${share}`;
  }
  const [some, all] = [i18n.number(finished), i18n.number(total)];
  return t`Downloaded ${some} of ${all}`;
}

/**
 * What can be done with the Download of something. `add` is missing while it can't be Downloaded. It also
 * keeps one that Soundfold would remove by itself.
 */
export interface DownloadActions {
  readonly add?: () => void;
  /** For once it has failed. */
  readonly tryAgain: () => void;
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
      tryAgain: () => void run(downloads.tryAgain(item)),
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
      tryAgain: () => void run(downloads.tryAgain(itemOf(spoken))),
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
    const progress = downloads?.progress(item);
    if (progress)
      return [
        ...(progress.state === "failed"
          ? [{ name: t`Try Download again`, onPress: actions.tryAgain }]
          : []),
        ...(progress.isAutomatic && actions.add
          ? [{ name: t`Keep Download`, onPress: actions.add }]
          : []),
        { name: t`Remove Download`, onPress: actions.remove },
      ];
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
