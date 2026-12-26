import { createContext, useContext, useSyncExternalStore } from "react";
import type { SourceConnections, SourceKind } from "@soundfold/core";

export const SourceContext = createContext<SourceConnections | undefined>(undefined);

const emptySubscribe = () => () => {};
const emptyState = () => undefined;

export function useSource(kind: SourceKind) {
  const connection = useContext(SourceContext)?.[kind];
  const state = useSyncExternalStore(
    connection?.state.subscribe ?? emptySubscribe,
    connection?.state.getState ?? emptyState,
  );
  return { connection, state };
}
