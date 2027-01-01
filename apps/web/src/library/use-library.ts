import type {
  Medium,
  RunningBooksLibrary,
  RunningMusicLibrary,
  RunningShowsLibrary,
} from "@soundfold/core";
import type { CoverSource } from "@soundfold/design";
import * as Result from "effect/Result";
import { useEffect, useState, useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

const emptySubscribe = () => () => {};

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

export function useRunningLibrary<Kind extends LibraryKind>(
  kind: Kind,
): Libraries[Kind] | undefined {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const libraries: Libraries | undefined =
    tab.status === "active" ? tab.running.libraries : undefined;
  return libraries?.[kind];
}

/** Reads a library copy. `select` must give the same value until something in it changes. */
export function useLibrary<Kind extends LibraryKind, Value>(
  kind: Kind,
  select: (library: Libraries[Kind]) => Value,
) {
  const library = useRunningLibrary(kind);
  return useSyncExternalStore(library?.state.subscribe ?? emptySubscribe, () =>
    library ? select(library) : undefined,
  );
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
