import type { SourceKind } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

const emptySubscribe = () => () => {};
const emptyState = () => undefined;

export function useSource(kind: SourceKind) {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const connection = tab.status === "active" ? tab.running.sources[kind] : undefined;
  const state = useSyncExternalStore(
    connection?.state.subscribe ?? emptySubscribe,
    connection?.state.getState ?? emptyState,
  );
  return { connection, state };
}
