/** Where each swell ends, as a share of the line. They are uneven, so that they don't look like arches. */
const ENDS = [0.18, 0.47, 0.71, 1];
/** The box of a progress line is 24 high. This leaves room for a thick line at the bottom and at the top. */
const BASE = 21;
const HIGHEST = 18;
/** The line never comes down to the base between two swells. */
const TROUGH = 0.12;

const round = (length: number) => Math.round(length * 100) / 100;
const heightOf = (share: number) => BASE - HIGHEST * share;

/** The progress line of an Episode as an SVG path, 24 high: a few swells, the wider the higher. */
export function swellsPath(
  /** How long the line is, in the units of the path. */
  width: number,
): string {
  const low = heightOf(TROUGH);
  return ENDS.reduce(
    (path, end, at) => {
      const start = ENDS[at - 1] ?? 0;
      const wide = end - start;
      const high = heightOf(TROUGH + (0.35 + wide) * 1.15);
      // A curve only comes three quarters of the way to the points that it bends towards.
      const bend = round(low + (high - low) / 0.75);
      const across = (share: number) => round((start + wide * share) * width);
      return `${path}C${across(0.2)} ${bend} ${across(0.8)} ${bend} ${across(1)} ${round(low)}`;
    },
    `M0 ${round(low)}`,
  );
}
