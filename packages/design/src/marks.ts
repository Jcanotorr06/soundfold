/** How wide the box of a mark is, in the units of its path. It is 24 high, as a progress line is. */
export const MARK_WIDTH = 52;

/**
 * Small versions of the progress lines, as SVG paths, that tell the Mediums apart in a mixed list: ripples,
 * even arches, and a low swell before a high one. Each leaves room for a round end on either side.
 */
export const markPaths = {
  music: "M2 12q6 -14 12 0t12 0t12 0t12 0",
  audiobook: "M2 21A12 18 0 0 1 26 21A12 18 0 0 1 50 21",
  podcast: "M2 20C5 10 13 10 17 17C22 -2 45 -2 50 20",
};
