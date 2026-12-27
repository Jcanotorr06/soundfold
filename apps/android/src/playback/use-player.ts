import { currentTrack, type ListeningState, type RunningCore } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

export const CoreContext = createContext<RunningCore | undefined>(undefined);

const emptySubscribe = () => () => {};

export const useCore = () => useContext(CoreContext);

/** Reads what is listened to. `select` must give the same value until something in it changes. */
export function useListening<Value>(select: (state: ListeningState) => Value) {
  const core = useCore();
  return useSyncExternalStore(core?.state.subscribe ?? emptySubscribe, () =>
    core ? select(core.state.getState()) : undefined,
  );
}

export const useCurrentTrack = () => useListening(currentTrack);
