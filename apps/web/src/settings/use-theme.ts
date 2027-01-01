import type { Theme } from "@soundfold/design";
import { useSyncExternalStore } from "react";

import { settings } from "../start-up.ts";

const deviceIsDark = matchMedia("(prefers-color-scheme:dark)");

// One listener for the whole page. A browser lets React redraw between two of them, and then one part of
// the page would be dark before another.
const watchers = new Set<() => void>();
const tellAll = () => {
  for (const onChange of watchers) onChange();
};
settings.state.subscribe(tellAll);
deviceIsDark.addEventListener("change", tellAll);

function watchTheme(onChange: () => void) {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
}

function shownTheme(): Theme {
  const { theme } = settings.state.getState();
  if (theme !== "device") return theme;
  return deviceIsDark.matches ? "dark" : "light";
}

/** Light or dark, whichever the page shows now. */
export const useTheme = () => useSyncExternalStore(watchTheme, shownTheme);
