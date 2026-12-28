import type { RunningMusicLibrary } from "@soundfold/core";

import { useLibrary } from "./use-library.ts";

export const useMusicLibrary = <Value>(select: (library: RunningMusicLibrary) => Value) =>
  useLibrary("music", select);
