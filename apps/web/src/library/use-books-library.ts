import type { RunningBooksLibrary } from "@soundfold/core";

import { useLibrary } from "./use-library.ts";

export const useBooksLibrary = <Value>(select: (library: RunningBooksLibrary) => Value) =>
  useLibrary("books", select);
