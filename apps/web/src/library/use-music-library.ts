import type { RunningMusicLibrary } from "@soundfold/core";
import type { CoverSource } from "@soundfold/design";
import * as Result from "effect/Result";
import { useEffect, useState, useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

const emptySubscribe = () => () => {};

function useRunningLibrary() {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  return tab.status === "active" ? tab.running.musicLibrary : undefined;
}

/** Reads the library copy. `select` must give the same value until something in it changes. */
export function useMusicLibrary<Value>(select: (library: RunningMusicLibrary) => Value) {
  const library = useRunningLibrary();
  return useSyncExternalStore(library?.state.subscribe ?? emptySubscribe, () =>
    library ? select(library) : undefined,
  );
}

/** The address of a cover on this device, once it is there. */
export function useCover(coverId: string | undefined) {
  const library = useRunningLibrary();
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
export function useCoverSource(id: string | undefined): CoverSource | undefined {
  const address = useCover(id);
  return id === undefined || address === undefined ? undefined : { id, address };
}
