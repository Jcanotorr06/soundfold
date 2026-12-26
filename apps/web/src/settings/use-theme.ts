import type { Theme } from "@soundfold/design";
import { useSyncExternalStore } from "react";

import { settings } from "../start-up.ts";

const deviceIsDark = matchMedia("(prefers-color-scheme:dark)");

function watchTheme(onChange: () => void) {
  const stop = settings.state.subscribe(onChange);
  deviceIsDark.addEventListener("change", onChange);
  return () => {
    stop();
    deviceIsDark.removeEventListener("change", onChange);
  };
}

function shownTheme(): Theme {
  const { theme } = settings.state.getState();
  if (theme !== "device") return theme;
  return deviceIsDark.matches ? "dark" : "light";
}

/** Light or dark, whichever the page shows now. */
export const useTheme = () => useSyncExternalStore(watchTheme, shownTheme);
