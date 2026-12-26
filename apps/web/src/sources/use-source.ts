import type { RunningSourceConnection, SourceKind, SourceStatus } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

const emptySubscribe = () => () => {};
const all = (state: SourceStatus | undefined) => state;

export function useSource(kind: SourceKind): ReturnType<typeof useSource<SourceStatus | undefined>>;
export function useSource<Value>(
  kind: SourceKind,
  select: (state: SourceStatus | undefined) => Value,
): {
  connection: RunningSourceConnection | undefined;
  state: Value;
};
export function useSource<Value>(
  kind: SourceKind,
  select: (state: SourceStatus | undefined) => Value | SourceStatus | undefined = all,
) {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const connection = tab.status === "active" ? tab.running.sources[kind] : undefined;
  const state = useSyncExternalStore(connection?.state.subscribe ?? emptySubscribe, () =>
    select(connection?.state.getState()),
  );
  return { connection, state };
}
