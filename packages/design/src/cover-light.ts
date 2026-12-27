import { encode } from "fast-png";

import { luminance, type Oklab, readable, type Rgb, toHex, toOklab, toRgb } from "./color.ts";
import { basePalette, type Palette, type Theme } from "./tokens.ts";

/** A decoded cover: four bytes for each pixel, for red, green, blue and opacity. */
export interface CoverPixels {
  readonly width: number;
  readonly height: number;
  readonly data: ArrayLike<number>;
}

/** What a cover gives the page about its item, which otherwise keeps the base palette. */
export interface ItemColors {
  /** The color at the top of the page, which fades into the background before the list. */
  readonly fade: string;
  /** The colors of the page's main button. */
  readonly button: Pick<Palette, "primary" | "primaryHover" | "primaryForeground">;
}

export interface Light {
  readonly colors: Palette;
  /** A small PNG to stretch over the whole screen. Without one, the screen is plain. */
  readonly backdrop: Uint8Array<ArrayBuffer> | undefined;
  /** A small PNG to stretch behind the cover, and past its edges by `GLOW_REACH`. */
  readonly glow: Uint8Array<ArrayBuffer> | undefined;
  /** A grey cover gives none, so its page is neutral. */
  readonly item: ItemColors | undefined;
}

/** How many pixels across and down an app needs to read from a cover. */
export const COVER_SAMPLE = 32;

/** How far the glow goes past each edge of the cover, as a part of the cover's size. */
export const GLOW_REACH = 0.16;

// docs/visual-design.md#color
const BANDS = {
  light: { darkest: 0.74, lightest: 0.98, mostChroma: 0.12, towards: "black" },
  dark: { darkest: 0.16, lightest: 0.46, mostChroma: 0.13, towards: "white" },
} as const;
/** Any lower in light or higher in dark, and quieter text can't be read on some hue. */
const FADES = {
  light: { lightness: 0.86, chroma: 0.085 },
  dark: { lightness: 0.36, chroma: 0.105 },
} as const;
const COLORED = 0.03;
const LEAST_COLORED_PIXELS = 0.08;

const CELLS = 10;
const BACKDROP = 40;
const SOFTNESS = 0.8;
/** The same, as a part of the glow's own size. */
const GLOW_EDGE = GLOW_REACH / (1 + 2 * GLOW_REACH);

const chromaOf = ([, a, b]: Oklab) => Math.hypot(a, b);

interface Pixel {
  readonly color: Oklab;
  readonly opacity: number;
}

function average(pixels: ReadonlyArray<Pixel>): Oklab | undefined {
  let [lightness, a, b, total] = [0, 0, 0, 0];
  for (const { color, opacity } of pixels) {
    lightness += color[0] * opacity;
    a += color[1] * opacity;
    b += color[2] * opacity;
    total += opacity;
  }
  return total === 0 ? undefined : [lightness / total, a / total, b / total];
}

/** The hue that covers the most ground, counting a strong color for more than a faint one. */
function mainColor(pixels: ReadonlyArray<Pixel>) {
  const hues = 18;
  const groups = Array.from({ length: hues }, () => ({ a: 0, b: 0, count: 0, weight: 0 }));
  for (const { color, opacity } of pixels) {
    const chroma = chromaOf(color);
    const turn = Math.atan2(color[2], color[1]) / (2 * Math.PI) + 0.5;
    const group = groups[Math.floor(turn * hues) % hues];
    if (!group || chroma <= COLORED || opacity === 0) continue;
    group.a += color[1];
    group.b += color[2];
    group.count++;
    group.weight += chroma;
  }
  const { a, b, count } = groups.reduce((most, group) =>
    group.weight > most.weight ? group : most,
  );
  return { hue: Math.atan2(b, a), chroma: Math.hypot(a, b) / Math.max(1, count) };
}

/** Shrinks the cover to a few cells. Its shape is lost, because the light fills the whole screen. */
function toCells(pixels: ReadonlyArray<Pixel>, width: number, height: number, overall: Oklab) {
  const range = (cell: number, size: number) => {
    const start = Math.floor((cell * size) / CELLS);
    return { start, end: Math.max(start + 1, Math.floor(((cell + 1) * size) / CELLS)) };
  };
  return Array.from({ length: CELLS * CELLS }, (_, cell) => {
    const across = range(cell % CELLS, width);
    const down = range(Math.floor(cell / CELLS), height);
    const inside: Array<Pixel> = [];
    for (let y = down.start; y < down.end; y++) {
      inside.push(...pixels.slice(y * width + across.start, y * width + across.end));
    }
    return average(inside) ?? overall;
  });
}

/** For each pixel along one side of the backdrop, how much of each cell it shows. */
const SHARES = Array.from({ length: BACKDROP }, (_, pixel) => {
  const position = ((pixel + 0.5) * CELLS) / BACKDROP - 0.5;
  const shares = Array.from({ length: CELLS }, (_cell, cell) =>
    Math.exp(-((cell - position) ** 2) / (2 * SOFTNESS ** 2)),
  );
  const total = shares.reduce((sum, share) => sum + share, 0);
  return shares.map((share) => share / total);
});

/** Blurs one part of the cells' color, such as red, first across and then down. */
function blur(cells: ReadonlyArray<number>) {
  const rows = Array.from({ length: CELLS }, (_, row) =>
    SHARES.map((shares) =>
      shares.reduce((sum, share, column) => sum + share * (cells[row * CELLS + column] ?? 0), 0),
    ),
  );
  return SHARES.flatMap((shares) =>
    SHARES.map((_, x) =>
      Math.round(shares.reduce((sum, share, row) => sum + share * (rows[row]?.[x] ?? 0), 0)),
    ),
  );
}

/** For each pixel along one side of the glow, how strong it is: whole behind the cover, then fading. */
const STRENGTHS = Array.from({ length: BACKDROP }, (_, pixel) => {
  const fromEdge = (Math.min(pixel, BACKDROP - 1 - pixel) + 0.5) / BACKDROP;
  return Math.min(1, fromEdge / GLOW_EDGE) ** 2;
});

// Copied, because the encoder's type allows memory that an app can't turn into a file.
const toPng = (channels: 3 | 4, data: Uint8Array) =>
  Uint8Array.from(encode({ width: BACKDROP, height: BACKDROP, channels, data }));

/** The cover's own colors, blurred. It is no ground for text, so it fades out before there is any. */
function glowFrom(cells: ReadonlyArray<Oklab>) {
  const colors = cells.map((cell) =>
    toRgb({ lightness: cell[0], chroma: chromaOf(cell), hue: Math.atan2(cell[2], cell[1]) }),
  );
  const parts = [0, 1, 2].map((part) => blur(colors.map((color) => color[part] ?? 0)));
  const picture = new Uint8Array(BACKDROP * BACKDROP * 4);
  for (let index = 0; index < BACKDROP * BACKDROP; index++) {
    const strength =
      (STRENGTHS[index % BACKDROP] ?? 0) * (STRENGTHS[Math.floor(index / BACKDROP)] ?? 0);
    picture.set([...parts.map((part) => part[index] ?? 0), Math.round(255 * strength)], index * 4);
  }
  return toPng(4, picture);
}

/** The color at the top of an item's page. The hue is in radians. */
export const itemFade = (hue: number, theme: Theme) => toHex(toRgb({ ...FADES[theme], hue }));

function lightFor(
  theme: Theme,
  cells: ReadonlyArray<Oklab>,
  main: { hue: number; chroma: number } | undefined,
): Omit<Light, "glow"> {
  const { darkest, lightest, mostChroma, towards } = BANDS[theme];
  const lit = cells.map((cell) =>
    toRgb({
      lightness: darkest + (lightest - darkest) * cell[0],
      chroma: main ? Math.min(mostChroma, chromaOf(cell) * 1.7) : 0,
      hue: Math.atan2(cell[2], cell[1]),
    }),
  );
  const [red, green, blue] = [0, 1, 2].map((part) => blur(lit.map((cell) => cell[part] ?? 0)));
  const picture = new Uint8Array(BACKDROP * BACKDROP * 3);
  let worst = theme === "light" ? 1 : 0;
  for (let index = 0; index < BACKDROP * BACKDROP; index++) {
    const pixel: Rgb = [red?.[index] ?? 0, green?.[index] ?? 0, blue?.[index] ?? 0];
    picture.set(pixel, index * 3);
    worst = (theme === "light" ? Math.min : Math.max)(worst, luminance(pixel));
  }

  const { hue, chroma } = main ?? { hue: 0, chroma: 0 };
  const color = (lightness: number, most: number) => ({
    lightness,
    chroma: Math.min(chroma, most),
    hue,
  });
  const surface = (light: number, dark: number) =>
    toRgb(color(theme === "light" ? light : dark, theme === "light" ? 0.03 : 0.04));
  const background = surface(0.95, 0.2);
  const card = surface(0.985, 0.26);
  const secondary = surface(0.9, 0.32);
  const grounds = [worst, ...[background, card, secondary].map(luminance)];
  const readableOnAll = (light: number, dark: number, most: number, least: number) =>
    readable(color(theme === "light" ? light : dark, most), grounds, least, towards);

  const foreground = toHex(readableOnAll(0.27, 0.97, theme === "light" ? 0.06 : 0.01, 7));
  const button = {
    primary: toHex(readableOnAll(0.42, 0.86, 0.11, 4.6)),
    primaryHover: toHex(readableOnAll(0.3, 0.94, 0.08, 4.6)),
    primaryForeground: toHex(background),
  };
  return {
    colors: {
      background: toHex(background),
      foreground,
      mutedForeground: toHex(readableOnAll(0.42, 0.84, 0.05, 4.6)),
      card: toHex(card),
      ...button,
      secondary: toHex(secondary),
      link: toHex(readableOnAll(0.42, 0.84, 0.14, 4.6)),
      // Red on every cover, whatever its main hue.
      destructive: toHex(
        readable(
          { lightness: theme === "light" ? 0.42 : 0.84, chroma: 0.16, hue: 0.45 },
          grounds,
          4.6,
          towards,
        ),
      ),
      border: toHex(surface(0.8, 0.42)),
      input: toHex(readableOnAll(0.55, 0.65, 0.05, 3.1)),
      coverEdge: `${foreground}29`,
    },
    backdrop: toPng(3, picture),
    item: main && { fade: itemFade(main.hue, theme), button },
  };
}

const plain: Record<Theme, Light> = {
  light: { colors: basePalette.light, backdrop: undefined, glow: undefined, item: undefined },
  dark: { colors: basePalette.dark, backdrop: undefined, glow: undefined, item: undefined },
};

/**
 * Works out the background and colors that a cover gives a screen, in both themes. It blurs, so call
 * it once for each cover and keep the result. Pass `undefined` when there is no cover, or when its
 * pixels can't be read.
 */
export function lightFromCover(cover: CoverPixels | undefined): Record<Theme, Light> {
  if (!cover) return plain;
  const { width, height, data } = cover;
  const pixels = Array.from({ length: width * height }, (_, index) => {
    const part = (offset: number) => data[index * 4 + offset] ?? 0;
    return { color: toOklab([part(0), part(1), part(2)]), opacity: part(3) / 255 };
  });
  const overall = average(pixels);
  if (!overall) return plain;

  const seen = pixels.filter(({ opacity }) => opacity > 0);
  const colored = seen.filter(({ color }) => chromaOf(color) > COLORED).length;
  // A grey cover gives no hue at all, not even from a small colored label on it.
  const main = colored / seen.length < LEAST_COLORED_PIXELS ? undefined : mainColor(seen);
  const cells = toCells(pixels, width, height, overall);
  const glow = glowFrom(cells);
  return {
    light: { ...lightFor("light", cells, main), glow },
    dark: { ...lightFor("dark", cells, main), glow },
  };
}
