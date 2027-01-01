import type { RunningHome } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

const emptySubscribe = () => () => {};

/** Reads what Home shows below the lines. `select` must give the same value until something in it changes. */
export function useHome<Value>(select: (home: RunningHome) => Value) {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const home = tab.status === "active" ? tab.running.home : undefined;
  return useSyncExternalStore(home?.subscribe ?? emptySubscribe, () =>
    home ? select(home) : undefined,
  );
}
