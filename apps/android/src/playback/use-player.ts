import type { ListeningState, RunningCore } from "@soundfold/core";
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

/** The current Track of the Queue, or nothing while there is no Queue. */
export const useCurrentTrack = () => useListening(({ queue, player }) => queue?.[player.index]);

/** Whether something is meant to be heard, also while the connection is down. */
export const isPlaying = ({ player: { status } }: ListeningState) =>
  status === "playing" || status === "reconnecting";
