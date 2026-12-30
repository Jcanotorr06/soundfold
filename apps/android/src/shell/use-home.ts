import type { RunningHome } from "@soundfold/core";
import { createContext, useContext, useSyncExternalStore } from "react";

export const HomeContext = createContext<RunningHome | undefined>(undefined);

const emptySubscribe = () => () => {};

/** Reads what Home shows below the lines. `select` must give the same value until something in it changes. */
export function useHome<Value>(select: (home: RunningHome) => Value) {
  const home = useContext(HomeContext);
  return useSyncExternalStore(home?.subscribe ?? emptySubscribe, () =>
    home ? select(home) : undefined,
  );
}
