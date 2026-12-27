import type { CoverSource } from "@soundfold/design";
import { createContext, useContext, useEffect } from "react";

import { useCover } from "../library/use-music-library.ts";

/** Tells the frame which cover the page is about. */
export const PageCover = createContext<(cover: CoverSource | undefined) => void>(() => {});

/** Lights the page from its own cover until something plays, whose cover then lights every page. */
export function usePageCover(id: string | undefined) {
  const address = useCover(id);
  const setCover = useContext(PageCover);
  useEffect(() => {
    if (id === undefined || address === undefined) return undefined;
    setCover({ id, address });
    return () => setCover(undefined);
  }, [setCover, id, address]);
}
