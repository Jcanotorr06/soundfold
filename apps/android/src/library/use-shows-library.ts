import type { RunningShowsLibrary } from "@soundfold/core";

import { useLibrary } from "./use-library.ts";

export const useShowsLibrary = <Value>(select: (library: RunningShowsLibrary) => Value) =>
  useLibrary("shows", select);
