import type { CoverSource } from "@soundfold/design";
import { useIsFocused } from "expo-router";
import { createContext, useContext, useEffect } from "react";

import { useCover } from "../library/use-music-library.ts";

/** Tells the app which cover the screen is about. */
export const PageCover = createContext<(cover: CoverSource | undefined) => void>(() => {});

/** Lights the app from a screen's own cover until something plays, whose cover then lights everything. */
export function usePageCover(id: string | undefined) {
  const address = useCover(id);
  const setCover = useContext(PageCover);
  // The other tabs stay open behind this one.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || id === undefined || address === undefined) return undefined;
    setCover({ id, address });
    return () => setCover(undefined);
  }, [setCover, focused, id, address]);
}
