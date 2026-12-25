import { basePalette, colorVariables, fontWidth, spacing, textSizes } from "@soundfold/design";

// Turns the design tokens into each app's theme variables. Tailwind makes classes from those in
// @theme, such as text-display and gap-covers.

const HEADER =
  "/* Written by `pnpm tokens` from packages/design/src/tokens.ts, so change the values there. */\n";

const light = colorVariables(basePalette.light);
const dark = colorVariables(basePalette.dark);
const names = Object.keys(light);

const block = (selector: string, lines: ReadonlyArray<string>) =>
  `${selector} {\n${lines.map((line) => `${line.replaceAll(/^(?=.)/gmu, "  ")}\n`).join("")}}`;
const rem = (pixels: number) => `${pixels / 16}rem`;

const texts = Object.entries(textSizes).flatMap(([name, { size, lineHeight, letterSpacing }]) => {
  const lines = [`--text-${name}: ${rem(size)};`, `--text-${name}--line-height: ${lineHeight};`];
  if (letterSpacing !== 0) lines.push(`--text-${name}--letter-spacing: ${letterSpacing}em;`);
  return lines;
});
const distances = Object.entries(spacing).map(
  ([name, distance]) => `--spacing-${name}: ${rem(distance)};`,
);
const theme = block("@theme", [...texts, ...distances]);

const declare = (colors: Record<string, string>) =>
  Object.entries(colors).map(([name, color]) => `${name}: ${color};`);

const web = [
  // A browser can only melt one color into another when it knows that the variable holds a color.
  ...names.map((name) =>
    block(`@property ${name}`, [
      'syntax: "<color>";',
      "inherits: true;",
      "initial-value: transparent;",
    ]),
  ),
  block(":root", [
    ...names.map((name) => `${name}: light-dark(${light[name]}, ${dark[name]});`),
    `--font-width: ${fontWidth}%;`,
  ]),
  theme,
];

const android = [
  // Uniwind can't read light-dark().
  block("@layer theme", [
    block(":root", [
      block("@variant light", declare(light)),
      block("@variant dark", declare(dark)),
    ]),
  ]),
  theme,
];

/** The text of each file that `pnpm tokens` writes, by its path. */
export const tokenStyles: Readonly<Record<string, string>> = {
  "apps/web/src/tokens.css": `${HEADER}${web.join("\n")}\n`,
  "apps/android/src/tokens.css": `${HEADER}${android.join("\n")}\n`,
};
