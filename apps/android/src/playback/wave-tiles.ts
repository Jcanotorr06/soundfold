import { pngAddress } from "@soundfold/design";
import { encode } from "fast-png";
import { PixelRatio } from "react-native";

// Android can't draw a curve without more native code. So one ripple is drawn here once, and shown over
// and over beside itself. Its color comes from the screen.

/** One ripple, and the height of the line, in dp. */
export const RIPPLE = 40;
export const LINE_HEIGHT = 24;

function drawTile(swing: number, thickness: number): string {
  const scale = PixelRatio.get();
  const [width, height] = [Math.round(RIPPLE * scale), Math.round(LINE_HEIGHT * scale)];
  const data = new Uint8Array(width * height * 4).fill(255);
  for (let x = 0; x < width; x++) {
    const turn = (2 * Math.PI * (x + 0.5)) / width;
    const middle = height / 2 - swing * scale * Math.sin(turn);
    // A steep part of the line is as thick as a flat one.
    const slope = (swing * scale * 2 * Math.PI * Math.cos(turn)) / width;
    const steepness = Math.hypot(1, slope);
    for (let y = 0; y < height; y++) {
      const away = Math.abs(y + 0.5 - middle) / steepness;
      const cover = Math.min(1, Math.max(0, (thickness * scale) / 2 - away + 0.5));
      data[(y * width + x) * 4 + 3] = Math.round(255 * cover);
    }
  }
  return pngAddress(encode({ width, height, channels: 4, data }));
}

const drawn = new Map<string, string>();

/** The address of a ripple. Each one is drawn once. */
export function waveTile(shape: "lively" | "calm", thickness: 2 | 4): string {
  const key = `${shape}-${thickness}`;
  const tile = drawn.get(key) ?? drawTile(shape === "lively" ? 7 : 1.75, thickness);
  drawn.set(key, tile);
  return tile;
}
