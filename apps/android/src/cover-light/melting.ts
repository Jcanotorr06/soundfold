import { colorVariables, mix, type Palette, type Theme } from "@soundfold/design";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { Uniwind } from "uniwind";

import { useMotion } from "../device-settings.ts";

/** How long colors take to melt into others, in milliseconds. */
export const MELT = 1000;
// Each step redraws everything that is lit, so there are a few of them instead of one for each frame.
const STEP = 60;

// Uniwind keeps the styles of every step until something they depend on changes. Changing no variables
// counts, and also redraws the whole app, so this waits until nobody is looking.
AppState.addEventListener("change", (state) => {
  if (state === "background") Uniwind.updateCSSVariables(Uniwind.currentTheme, {});
});

type Colors = Record<string, string>;

const same = (one: Colors, other: Colors) =>
  Object.entries(one).every(([name, color]) => other[name] === color);

/**
 * These colors as theme variables, for `ScopedVariables`. New ones melt in, unless the listener wants no
 * motion. Pass the same object for as long as the colors are the same.
 */
export function useMeltingColors(palette: Partial<Palette>, theme: Theme): Colors {
  const melts = useMotion();
  const [shown, setShown] = useState({ theme, colors: colorVariables(palette) });
  const latest = useRef(shown.colors);
  const target = colorVariables(palette);
  // The device goes from light to dark at once, so these do too. A melt also ends at once when the
  // listener turns motion off.
  if (shown.theme !== theme || (!melts && !same(target, shown.colors))) {
    setShown({ theme, colors: target });
  }

  useEffect(() => {
    latest.current = shown.colors;
  }, [shown]);
  useEffect(() => {
    const from = latest.current;
    const to = colorVariables(palette);
    if (!melts || same(to, from)) return undefined;
    const start = performance.now();
    let last = start;
    let frame = requestAnimationFrame(function step() {
      const now = performance.now();
      const share = Math.min(1, (now - start) / MELT);
      if (now - last >= STEP || share === 1) {
        last = now;
        const colors: Colors = Object.fromEntries(
          Object.entries(to).map(([name, color]) => [name, mix(from[name] ?? color, color, share)]),
        );
        setShown({ theme, colors });
      }
      if (share < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [palette, theme, melts]);
  return shown.colors;
}
