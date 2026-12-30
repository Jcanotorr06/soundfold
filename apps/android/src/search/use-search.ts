import type { RunningSearch } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

/**
 * How long search works before the app gets its turn. That is longer than in a browser, because React Native
 * only goes on with the next frame, and Android draws, scrolls and types on a thread of its own.
 */
export const SEARCH_TURN_MILLIS = 12;

export const SearchContext = createContext<RunningSearch | undefined>(undefined);

const emptySubscribe = () => () => {};

/** The running search, and what it has found so far. */
export function useSearch() {
  const search = useContext(SearchContext);
  const state = useSyncExternalStore(search?.state.subscribe ?? emptySubscribe, () =>
    search?.state.getState(),
  );
  return { find: search?.find, state };
}
