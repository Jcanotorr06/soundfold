import type { Settings } from "@soundfold/core";

/** Gives the whole page the listener's theme and motion. styles.css does the rest. */
export function showAppearance({ theme, reduceMotion }: Settings) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.toggleAttribute("data-reduce-motion", reduceMotion === "always");
}
