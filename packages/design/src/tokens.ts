export type Theme = "light" | "dark";

/** What each color is for. An app gives every role to a theme variable, such as `--muted-foreground`. */
export interface Palette {
  /** The plain color of a screen, which is also behind a cover's light. */
  readonly background: string;
  readonly foreground: string;
  readonly mutedForeground: string;
  /** A raised surface. */
  readonly card: string;
  /** The main action. */
  readonly primary: string;
  readonly primaryHover: string;
  readonly primaryForeground: string;
  /** A quieter button, and the ground of a control under the pointer. */
  readonly secondary: string;
  /** Links and focus outlines. */
  readonly link: string;
  readonly destructive: string;
  readonly border: string;
  /** The outline of a text box, which must stand out more than a border. */
  readonly input: string;
  /** Keeps a white cover visible on a white screen. */
  readonly coverEdge: string;
}

/** Wherever no cover gives any color: docs/visual-design.md#base-palette. */
export const basePalette: Record<Theme, Palette> = {
  light: {
    background: "#f3f4f5",
    foreground: "#16181b",
    mutedForeground: "#53585e",
    card: "#ffffff",
    primary: "#12695f",
    primaryHover: "#1c2c3a",
    primaryForeground: "#edf5f7",
    secondary: "#e2e4e7",
    link: "#2b5db0",
    destructive: "#a8201f",
    border: "#c9ccd0",
    input: "#767c83",
    coverEdge: "#16181b29",
  },
  dark: {
    background: "#16181b",
    foreground: "#f1f2f3",
    mutedForeground: "#adb2b8",
    card: "#23262a",
    primary: "#83ded0",
    primaryHover: "#a5eadf",
    primaryForeground: "#16181b",
    secondary: "#2d3136",
    link: "#6699ef",
    destructive: "#ff9c98",
    border: "#3c4147",
    input: "#7d848c",
    coverEdge: "#f1f2f329",
  },
};

/** Dims what is behind a menu, in light and dark. */
export const backdrop = "#00000080";

/** Sizes in pixels at normal text size. Letter spacing is a share of the size. */
export const textSizes = {
  display: { size: 48, lineHeight: 1.15, letterSpacing: -0.035 },
  heading: { size: 32, lineHeight: 1.2, letterSpacing: -0.025 },
  title: { size: 20, lineHeight: 1.4, letterSpacing: 0 },
  body: { size: 16, lineHeight: 1.5, letterSpacing: 0 },
  caption: { size: 14, lineHeight: 1.4, letterSpacing: 0 },
  /** Only for the names in the bottom navigation. */
  label: { size: 12, lineHeight: 1.4, letterSpacing: 0 },
} as const;

/** How wide Mona Sans is drawn, as a percentage of its normal width. */
export const fontWidth = 125;

/** Distances in pixels, beside the 4-pixel steps that both apps get from Tailwind. */
export const spacing = {
  /** Between a screen's edge and what is on it. */
  gutter: 24,
  /** Between two covers side by side. */
  covers: 16,
  /** Between two parts of a screen. */
  section: 40,
} as const;

/** Colors as theme variables, such as `--muted-foreground`, which both apps name the same way. */
export function colorVariables(palette: Partial<Palette>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(palette).map(([role, color]: [string, string]) => [
      `--${role.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`,
      color,
    ]),
  );
}
