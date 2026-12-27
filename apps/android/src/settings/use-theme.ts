import type { Theme } from "@soundfold/design";
import { useUniwind } from "uniwind";

/** Light or dark, whichever the app shows now. */
export const useTheme = (): Theme => (useUniwind().theme === "dark" ? "dark" : "light");
