import type { RunningSearch, SearchState } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

const emptySubscribe = () => () => {};

/** The running search, and what it has found so far. */
export function useSearch(): {
  readonly find: RunningSearch["find"] | undefined;
  readonly state: SearchState | undefined;
} {
  const search = useSyncExternalStore(activeTab.state.subscribe, runningSearch);
  const state = useSyncExternalStore(search?.state.subscribe ?? emptySubscribe, () =>
    search?.state.getState(),
  );
  return { find: search?.find, state };
}

function runningSearch() {
  const tab = activeTab.state.getState();
  return tab.status === "active" ? tab.running.search : undefined;
}
