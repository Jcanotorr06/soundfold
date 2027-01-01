import { encode } from "fast-png";

// Covers for the tests and for each app's cover light page, before there is a real library.

type Color = readonly [red: number, green: number, blue: number];

interface Drawing {
  readonly tall?: true;
  /** The color at a point, where both x and y go from 0 to 1. */
  readonly at: (x: number, y: number) => Color;
}

const WIDTH = 160;

/** Always the same for the same tile, so that every run draws the same cover. */
const scatter = (x: number, y: number, salt: number) =>
  Math.floor(Math.abs(Math.sin(x * 12.9898 + y * 78.233 + salt * 37.719) * 43758.5453) % 256);

const inCircle = (x: number, y: number, centerX: number, centerY: number, radius: number) =>
  Math.hypot(x - centerX, y - centerY) < radius;

const drawings = {
  white: { at: () => [255, 255, 255] },
  black: { at: () => [0, 0, 0] },
  grey: {
    tall: true,
    at: (x, y) => {
      const value = inCircle(x, y * 1.5, 0.5, 0.6, 0.3) ? 225 : 60 + Math.round(y * 90);
      return [value, value, value];
    },
  },
  // Grey art with a small colored label on it, which is still a grey cover.
  labelled: {
    at: (x, y) => {
      if (x > 0.76 && x < 0.94 && y > 0.76 && y < 0.94) return [220, 20, 30];
      const value = 40 + Math.round(x * 180);
      return [value, value, value];
    },
  },
  busy: {
    at: (x, y) => {
      const column = Math.floor(x * 20);
      const row = Math.floor(y * 20);
      return [scatter(column, row, 1), scatter(column, row, 2), scatter(column, row, 3)];
    },
  },
  red: { tall: true, at: (_x, y) => (y > 0.7 ? [120, 0, 10] : [255, 0, 0]) },
  yellow: { at: (x, y) => (inCircle(x, y, 0.5, 0.5, 0.32) ? [255, 170, 0] : [255, 240, 0]) },
  blue: { at: (x, y) => (inCircle(x, y, 0.3, 0.35, 0.2) ? [0, 220, 255] : [0, 20, 255]) },
  // Opposite colors side by side, where a blend of the two can be darker than both.
  clash: { tall: true, at: (x) => (x < 0.5 ? [255, 0, 60] : [0, 255, 80]) },
} satisfies Record<string, Drawing>;

export type MadeUpCover = keyof typeof drawings;

function draw({ at, tall }: Drawing) {
  const width = WIDTH;
  const height = tall ? WIDTH * 1.5 : WIDTH;
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index++) {
    const color = at((index % width) / width, Math.floor(index / width) / height);
    data.set([...color, 255], index * 4);
  }
  return { width, height, data };
}

/** Draws one of the made-up covers. */
export function madeUpCover(name: MadeUpCover) {
  const pixels = draw(drawings[name]);
  return { ...pixels, png: encode({ ...pixels, channels: 4 }) };
}

export const madeUpCovers = [
  "white",
  "black",
  "grey",
  "labelled",
  "busy",
  "red",
  "yellow",
  "blue",
  "clash",
] as const satisfies ReadonlyArray<MadeUpCover>;
