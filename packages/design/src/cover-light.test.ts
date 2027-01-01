import { decode } from "fast-png";
import { describe, expect, it } from "vite-plus/test";

import { itemFade, lightFromCover } from "./cover-light.ts";
import { madeUpCover, madeUpCovers } from "./made-up-covers.ts";
import { basePalette } from "./tokens.ts";

// Written from the WCAG definition, apart from the code under test.
function luminance(red: number, green: number, blue: number) {
  const [r = 0, g = 0, b = 0] = [red, green, blue].map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
type Color = [red: number, green: number, blue: number];
const rgbOf = (hex: string) =>
  [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Color;
const luminanceOf = (hex: string) => luminance(...rgbOf(hex));
const contrast = (one: number, other: number) =>
  (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);

/** The contrast between two theme colors. */
const on = (text: string, ground: string) => contrast(luminanceOf(text), luminanceOf(ground));

const mixed = (one: Color, other: Color, share: number) =>
  one.map((part, index) => part + ((other[index] ?? 0) - part) * share) as Color;

function pixelsOf(png: Uint8Array): Array<Color> {
  const { channels, data } = decode(png);
  return Array.from(
    { length: data.length / channels },
    (_, index) => Array.from(data.slice(index * channels, index * channels + 3)) as Color,
  );
}

/** The darkest and lightest spots a screen can show: every pixel, and halfway between neighbors. */
function extremes(png: Uint8Array): [number, number] {
  const { width } = decode(png);
  const pixels = pixelsOf(png);
  const all = pixels.flatMap((pixel, index) =>
    [0, 1, width, width + 1].map((step) =>
      luminance(...mixed(pixel, pixels[index + step] ?? pixel, 0.5)),
    ),
  );
  return [Math.min(...all), Math.max(...all)];
}

const cases = madeUpCovers.flatMap((name) => [
  { name, theme: "light" as const },
  { name, theme: "dark" as const },
]);

describe("on the worst spot of the background", () => {
  it.each(cases)("text and icons are readable: $name cover, $theme", ({ name, theme }) => {
    const { backdrop, colors } = lightFromCover(madeUpCover(name))[theme];
    if (!backdrop) throw new Error("The cover gave no background.");
    // The plain color shows in place of the picture when a device asks for more contrast.
    const spots = [...extremes(backdrop), luminanceOf(colors.background)];
    const worst = (color: string) =>
      Math.min(...spots.map((spot) => contrast(luminanceOf(color), spot)));

    for (const role of ["foreground", "mutedForeground", "link", "destructive"] as const) {
      expect(worst(colors[role]), role).toBeGreaterThanOrEqual(4.5);
    }
    // Icons, focus outlines and the shapes of buttons.
    for (const role of ["primary", "input"] as const) {
      expect(worst(colors[role]), role).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(cases)(
    "text on buttons and surfaces is readable: $name cover, $theme",
    ({ name, theme }) => {
      const { backdrop, colors } = lightFromCover(madeUpCover(name))[theme];
      if (!backdrop) throw new Error("The cover gave no background.");

      expect(on(colors.primaryForeground, colors.primary)).toBeGreaterThanOrEqual(4.5);
      expect(on(colors.primaryForeground, colors.primaryHover)).toBeGreaterThanOrEqual(4.5);
      for (const role of ["foreground", "mutedForeground", "link", "destructive"] as const) {
        expect(on(colors[role], colors.card), role).toBeGreaterThanOrEqual(4.5);
        expect(on(colors[role], colors.secondary), role).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});

/** How far a color is from grey, from 0 to 255. */
const tint = (rgb: Color) => Math.max(...rgb) - Math.min(...rgb);

it.each(cases)("destructive stays red: $name cover, $theme", ({ name, theme }) => {
  const [red, green, blue] = rgbOf(lightFromCover(madeUpCover(name))[theme].colors.destructive);
  expect(red - Math.max(green, blue)).toBeGreaterThanOrEqual(40);
});

const greyCovers = ["white", "black", "grey", "labelled"] as const;

/** What text can sit on: the cover's color, the plain background, and every blend of the two. */
const spotsOf = (fade: string, background: string) =>
  Array.from({ length: 21 }, (_, step) =>
    luminance(...mixed(rgbOf(fade), rgbOf(background), step / 20)),
  );

describe("the page of an item", () => {
  it.each(["light", "dark"] as const)("is readable on the fade, for every hue: %s", (theme) => {
    const { foreground, mutedForeground, link, background } = basePalette[theme];
    for (let tenths = 0; tenths < 3600; tenths++) {
      const spots = spotsOf(itemFade((tenths * Math.PI) / 1800, theme), background);
      const worst = (color: string) =>
        Math.min(...spots.map((spot) => contrast(luminanceOf(color), spot)));
      expect(worst(foreground), `text at ${tenths / 10}°`).toBeGreaterThanOrEqual(4.5);
      expect(worst(mutedForeground), `quieter text at ${tenths / 10}°`).toBeGreaterThanOrEqual(4.5);
      // The focus outline.
      expect(worst(link), `outline at ${tenths / 10}°`).toBeGreaterThanOrEqual(3);
    }
  });

  const colored = cases.filter(({ name }) => !(greyCovers as readonly string[]).includes(name));
  it.each(colored)("has a main button that stands out: $name cover, $theme", ({ name, theme }) => {
    const { item } = lightFromCover(madeUpCover(name))[theme];
    if (!item) throw new Error("The cover gave no color.");
    for (const spot of spotsOf(item.fade, basePalette[theme].background)) {
      expect(contrast(luminanceOf(item.button.primary), spot)).toBeGreaterThanOrEqual(3);
    }
    for (const ground of [item.button.primary, item.button.primaryHover]) {
      expect(on(item.button.primaryForeground, ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("takes the cover's main hue", () => {
    const { light, dark } = lightFromCover(madeUpCover("red"));
    for (const { item } of [light, dark]) {
      if (!item) throw new Error("The cover gave no color.");
      for (const color of [item.fade, item.button.primary]) {
        const [red, green, blue] = rgbOf(color);
        expect(red - Math.max(green, blue)).toBeGreaterThanOrEqual(30);
      }
    }
  });
});

describe("a grey cover", () => {
  it.each(greyCovers)("gives a neutral page: %s", (name) => {
    const { light, dark } = lightFromCover(madeUpCover(name));
    expect(light.item).toBeUndefined();
    expect(dark.item).toBeUndefined();
  });

  it.each(greyCovers)("gives no tint: %s", (name) => {
    for (const { backdrop, colors } of Object.values(lightFromCover(madeUpCover(name)))) {
      if (!backdrop) throw new Error("The cover gave no background.");
      // One step of difference is only rounding.
      expect(Math.max(...pixelsOf(backdrop).map(tint))).toBeLessThanOrEqual(1);
      // Red keeps its meaning on every cover.
      const { destructive: _, ...others } = colors;
      for (const [role, color] of Object.entries(others)) {
        expect(tint(rgbOf(color)), role).toBeLessThanOrEqual(1);
      }
    }
  });
});

it("keeps the cover's hues, where they are on the cover", () => {
  const { light, dark } = lightFromCover(madeUpCover("clash"));
  for (const { backdrop } of [light, dark]) {
    if (!backdrop) throw new Error("The cover gave no background.");
    const pixels = pixelsOf(backdrop);
    const side = Math.sqrt(pixels.length);
    const row = side * (side / 2);
    const [start, end] = [pixels[row], pixels[row + side - 1]];
    if (!start || !end) throw new Error("The background is smaller than expected.");
    // The cover is red on one side and green on the other.
    expect(start[0]).toBeGreaterThan(start[1] + 20);
    expect(end[1]).toBeGreaterThan(end[0] + 20);
  }
});

it("glows in the cover's own colors, and fades out before the edge", () => {
  const { light, dark } = lightFromCover(madeUpCover("clash"));
  expect(light.glow).toEqual(dark.glow);
  if (!light.glow) throw new Error("The cover gave no glow.");
  const { width, height, channels, data } = decode(light.glow);
  expect(channels).toBe(4);
  const at = (x: number, y: number) =>
    Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
  const middle = height / 2;
  const [red = 0, green = 0, , opacity] = at(width / 4, middle);
  // Red and green on the cover, and much stronger than on the background.
  expect(red - green).toBeGreaterThan(100);
  expect(opacity).toBe(255);
  const [otherRed = 0, otherGreen = 0] = at((width * 3) / 4, middle);
  expect(otherGreen - otherRed).toBeGreaterThan(100);
  for (const [x, y] of [
    [0, middle],
    [width - 1, middle],
    [width / 2, 0],
    [width / 2, height - 1],
  ] as const)
    expect(at(x, y)[3]).toBeLessThan(10);
});

// Typed from docs/visual-design.md#base-palette.
const base = {
  light: {
    background: "#f3f4f5",
    card: "#ffffff",
    foreground: "#16181b",
    primary: "#12695f",
    link: "#2b5db0",
  },
  dark: {
    background: "#16181b",
    card: "#23262a",
    foreground: "#f1f2f3",
    primary: "#83ded0",
    link: "#6699ef",
  },
};

it.each([
  ["no cover", undefined],
  ["a cover with nothing drawn on it", { width: 2, height: 1, data: new Uint8Array(8) }],
])("uses the base palette for %s", (_name, cover) => {
  const light = lightFromCover(cover);
  expect(light.light.colors).toMatchObject(base.light);
  expect(light.dark.colors).toMatchObject(base.dark);
  expect(light.light.backdrop).toBeUndefined();
  expect(light.dark.backdrop).toBeUndefined();
  expect(light.light.glow).toBeUndefined();
  expect(light.light.item).toBeUndefined();
});

it("ignores the see-through parts of a cover", () => {
  // Black that can't be seen, around red that can.
  const data = Uint8Array.from([0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
  const seen = lightFromCover({ width: 2, height: 2, data });
  const red = lightFromCover({ width: 1, height: 1, data: [255, 0, 0, 255] });
  expect(seen).toEqual(red);
});
