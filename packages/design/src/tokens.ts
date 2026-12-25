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

/** For screens with no cover to take color from: docs/visual-design.md#base-palette. */
export const basePalette: Record<Theme, Palette> = {
  light: {
    background: "#edf5f7",
    foreground: "#101923",
    mutedForeground: "#465a69",
    card: "#ffffff",
    primary: "#12695f",
    primaryHover: "#1c2c3a",
    primaryForeground: "#edf5f7",
    secondary: "#d9e6ea",
    link: "#2b5db0",
    destructive: "#a8201f",
    border: "#bfd0d7",
    input: "#6c8395",
    coverEdge: "#10192329",
  },
  dark: {
    background: "#101923",
    foreground: "#edf5f7",
    mutedForeground: "#a9bac6",
    card: "#1c2c3a",
    primary: "#83ded0",
    primaryHover: "#a5eadf",
    primaryForeground: "#101923",
    secondary: "#263a4b",
    link: "#6699ef",
    destructive: "#ff9c98",
    border: "#34495a",
    input: "#728a9c",
    coverEdge: "#edf5f729",
  },
};

/**
 * Sizes in pixels at normal text size. Letter spacing is a share of the size. Android cuts off the tails
 * of letters such as "y" when a line is tighter than these.
 */
export const textSizes = {
  display: { size: 48, lineHeight: 1.15, letterSpacing: -0.035 },
  heading: { size: 32, lineHeight: 1.2, letterSpacing: -0.025 },
  title: { size: 20, lineHeight: 1.4, letterSpacing: 0 },
  body: { size: 16, lineHeight: 1.5, letterSpacing: 0 },
  caption: { size: 14, lineHeight: 1.4, letterSpacing: 0 },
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

/** A palette as theme variables, such as `--muted-foreground`, which both apps name the same way. */
export function colorVariables(palette: Palette): Record<string, string> {
  return Object.fromEntries(
    Object.entries(palette).map(([role, color]: [string, string]) => [
      `--${role.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}`,
      color,
    ]),
  );
}
