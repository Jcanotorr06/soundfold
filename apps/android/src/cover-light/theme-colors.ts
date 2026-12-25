import { basePalette, colorVariables, mix, type Palette, type Theme } from "@soundfold/design";
import { Uniwind } from "uniwind";

// Uniwind holds one set of theme colors for the whole app. Changing them redraws every component that
// uses one, so a melt takes a few steps instead of one for each frame.

const MELT = 1000;
const STEP = 60;

type Colors = Record<string, string>;
const shown: Record<Theme, Colors> = {
  light: colorVariables(basePalette.light),
  dark: colorVariables(basePalette.dark),
};

const same = (one: Colors, other: Colors) =>
  Object.entries(one).every(([name, color]) => other[name] === color);

function show(theme: Theme, colors: Colors) {
  if (same(shown[theme], colors)) return;
  shown[theme] = colors;
  Uniwind.updateCSSVariables(theme, colors);
}

/** Gives the app new theme colors, at once or by melting into them. Call the result to stop a melt. */
export function changeColors(palettes: Record<Theme, Palette>, theme: Theme, melt: boolean) {
  const other = theme === "light" ? "dark" : "light";
  show(other, colorVariables(palettes[other]));

  const from = shown[theme];
  const to = colorVariables(palettes[theme]);
  if (!melt || same(from, to)) {
    show(theme, to);
    return () => {};
  }
  const start = performance.now();
  let last = start;
  let frame = requestAnimationFrame(function step() {
    const now = performance.now();
    const share = Math.min(1, (now - start) / MELT);
    if (now - last >= STEP || share === 1) {
      last = now;
      show(
        theme,
        Object.fromEntries(
          Object.entries(to).map(([name, color]) => [name, mix(from[name] ?? color, color, share)]),
        ),
      );
    }
    if (share < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
