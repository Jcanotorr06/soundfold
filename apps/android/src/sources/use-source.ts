import { createContext, useContext, useSyncExternalStore } from "react";
import type {
  RunningSourceConnection,
  SourceConnections,
  SourceKind,
  SourceStatus,
} from "@soundfold/core";

export const SourceContext = createContext<SourceConnections | undefined>(undefined);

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
  const connection = useContext(SourceContext)?.[kind];
  const state = useSyncExternalStore(connection?.state.subscribe ?? emptySubscribe, () =>
    select(connection?.state.getState()),
  );
  return { connection, state };
}
