import type { ListeningState } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

const emptySubscribe = () => () => {};

/** The running core, while the app runs in this tab. */
export function useCore() {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  return tab.status === "active" ? tab.running.core : undefined;
}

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
