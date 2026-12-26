import { createContext, useContext, useSyncExternalStore } from "react";
import type { MusicConnectionState } from "@soundfold/core";

export const MusicConnectionContext = createContext<MusicConnectionState | undefined>(undefined);

function emptySubscribe() {
  return () => {};
}

function emptyState() {
  return undefined;
}

export function useMusicConnection() {
  const connection = useContext(MusicConnectionContext);
  const state = useSyncExternalStore(
    connection?.state.subscribe ?? emptySubscribe,
    connection?.state.getState ?? emptyState,
  );
  return { connection, state };
}
