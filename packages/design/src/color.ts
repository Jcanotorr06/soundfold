// Colors in OKLCH, where the same lightness looks equally light in every hue.
// https://bottosson.github.io/posts/oklab/

export interface Oklch {
  readonly lightness: number;
  readonly chroma: number;
  /** In radians. */
  readonly hue: number;
}

/** Red, green and blue, each a whole number from 0 to 255. */
export type Rgb = readonly [red: number, green: number, blue: number];
export type Oklab = readonly [lightness: number, a: number, b: number];

// Worked out ahead, because a cover asks for these tens of thousands of times.
const LINEAR = Array.from({ length: 256 }, (_, byte) =>
  byte <= 10 ? byte / 3294.6 : ((byte / 255 + 0.055) / 1.055) ** 2.4,
);
const toLinear = (byte: number) => LINEAR[byte] ?? 0;

function toByte(linear: number) {
  const value = Math.min(1, Math.max(0, linear));
  return Math.round(
    255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055),
  );
}

export function toOklab(rgb: Rgb): Oklab {
  const [red, green, blue] = [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])];
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function toLinearRgb({ lightness, chroma, hue }: Oklch): Rgb {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** The nearest color a screen can show: same lightness and hue, with less chroma where it must be. */
export function toRgb(color: Oklch): Rgb {
  let { chroma } = color;
  let linear = toLinearRgb(color);
  while (chroma > 0.001 && linear.some((value) => value < -0.0005 || value > 1.0005)) {
    chroma *= 0.94;
    linear = toLinearRgb({ ...color, chroma });
  }
  return [toByte(linear[0]), toByte(linear[1]), toByte(linear[2])];
}

export const toHex = (rgb: Rgb) =>
  `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`;

/** Relative luminance, as WCAG defines it. */
export const luminance = ([red, green, blue]: Rgb) =>
  0.2126 * toLinear(red) + 0.7152 * toLinear(green) + 0.0722 * toLinear(blue);

const contrast = (one: number, other: number) =>
  (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);

/** The color itself, or the nearest one that stands out enough from every luminance given. */
export function readable(
  color: Oklch,
  grounds: ReadonlyArray<number>,
  least: number,
  towards: "black" | "white",
): Rgb {
  const step = towards === "black" ? -0.01 : 0.01;
  let { lightness } = color;
  let rgb = toRgb(color);
  while (
    lightness > 0 &&
    lightness < 1 &&
    grounds.some((ground) => contrast(luminance(rgb), ground) < least)
  ) {
    lightness = Math.min(1, Math.max(0, lightness + step));
    rgb = toRgb({ ...color, lightness });
  }
  return rgb;
}

const parts = (hex: string) => (hex.length === 7 ? `${hex}ff` : hex).slice(1).match(/../gu) ?? [];

/** A color on the way from one to another, for colors that melt. Both are as in a `Palette`. */
export function mix(from: string, to: string, share: number): string {
  const end = parts(to);
  return `#${parts(from)
    .map((part, index) => {
      const start = Number.parseInt(part, 16);
      const value = start + (Number.parseInt(end[index] ?? part, 16) - start) * share;
      return Math.round(value).toString(16).padStart(2, "0");
    })
    .join("")}`;
}
