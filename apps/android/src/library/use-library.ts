import type {
  Medium,
  RunningBooksLibrary,
  RunningMusicLibrary,
  RunningShowsLibrary,
} from "@soundfold/core";
import type { CoverSource } from "@soundfold/design";
import type * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useLocalSearchParams } from "expo-router";
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";

import { useCommand } from "../use-command.ts";

/** Each Medium has a library of its own. Books and Shows share their covers, which come from one Source. */
interface Libraries {
  readonly music: RunningMusicLibrary;
  readonly books: RunningBooksLibrary;
  readonly shows: RunningShowsLibrary;
}
export type LibraryKind = keyof Libraries;
/** Which library has the items of a Medium. */
export const libraryOf = {
  music: "music",
  audiobook: "books",
  podcast: "shows",
} as const satisfies Readonly<Record<Medium, LibraryKind>>;

export const LibrariesContext = createContext<Libraries | undefined>(undefined);

export const useRunningLibrary = <Kind extends LibraryKind>(
  kind: Kind,
): Libraries[Kind] | undefined => useContext(LibrariesContext)?.[kind];

const emptySubscribe = () => () => {};

function useSelected<
  Library extends { readonly state: { readonly subscribe: (changed: () => void) => () => void } },
  Value,
>(library: Library | undefined, select: (library: Library) => Value) {
  return useSyncExternalStore(library?.state.subscribe ?? emptySubscribe, () =>
    library ? select(library) : undefined,
  );
}

/** Reads a library copy. `select` must give the same value until something in it changes. */
export function useLibrary<Kind extends LibraryKind, Value>(
  kind: Kind,
  select: (library: Libraries[Kind]) => Value,
) {
  return useSelected(useRunningLibrary(kind), select);
}

/** What a library has of only what is Downloaded, which the whole library also has. */
type ShownLibraries = {
  readonly [Kind in LibraryKind]: Effect.Success<ReturnType<Libraries[Kind]["onlyDownloaded"]>>;
};
/** Missing where nothing can be Downloaded. */
export const DownloadedLibrariesContext = createContext<ShownLibraries | undefined>(undefined);

/**
 * Whether the **Downloaded** filter is on, in the address of a library and of each page opened from there.
 * It is missing where the filter was never on.
 */
export type DownloadedParam = { readonly downloaded?: "1" | "0" };

/** Whether this screen shows only what is Downloaded. */
export function useDownloadedOnly() {
  const { downloaded } = useLocalSearchParams<DownloadedParam>();
  const hasFilter = useContext(DownloadedLibrariesContext) !== undefined;
  return hasFilter && downloaded === "1";
}

/** Goes with the address of a page that is opened from here, so that the filter stays on there. */
export const useFilterParam = (): DownloadedParam =>
  useDownloadedOnly() ? { downloaded: "1" } : {};

/** Like `useLibrary`, but with only what is Downloaded while the filter is on. */
export function useShownLibrary<Kind extends LibraryKind, Value>(
  kind: Kind,
  select: (library: ShownLibraries[Kind]) => Value,
) {
  const whole: ShownLibraries | undefined = useContext(LibrariesContext);
  const downloaded = useContext(DownloadedLibrariesContext);
  return useSelected((useDownloadedOnly() ? downloaded : whole)?.[kind], select);
}

/** The address of a cover on this device, once it is there. */
export function useCover(coverId: string | undefined, kind: LibraryKind = "music") {
  const library = useRunningLibrary(kind);
  const run = useCommand();
  const [loaded, setLoaded] = useState<{ readonly id: string; readonly address: string }>();
  useEffect(() => {
    if (!library || coverId === undefined) return;
    const scrolledPast = new AbortController();
    run(library.covers.load(coverId), scrolledPast.signal).then(
      (result) => {
        if (Result.isSuccess(result)) setLoaded({ id: coverId, address: result.success });
      },
      (defect: unknown) => {
        // Scrolling past interrupts it, which is no failure.
        if (!scrolledPast.signal.aborted) throw defect;
      },
    );
    return () => scrolledPast.abort();
  }, [library, coverId, run]);
  if (coverId === undefined) return undefined;
  // Covers that were seen before are there at once.
  return loaded?.id === coverId ? loaded.address : library?.covers.shown(coverId);
}

/** A cover on this device to light a screen with, once it is there. */
export function useCoverSource(
  id: string | undefined,
  kind?: LibraryKind,
): CoverSource | undefined {
  const address = useCover(id, kind);
  return id === undefined || address === undefined ? undefined : { id, address };
}
