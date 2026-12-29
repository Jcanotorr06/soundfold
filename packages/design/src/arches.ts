/** How high the box of a progress line is, on every client. */
const HEIGHT = 24;
/** Leaves room for a thick line at the bottom and at the top. */
const BASE = HEIGHT - 3;
const ARCH = BASE - 3;

const round = (length: number) => Math.round(length * 100) / 100;

/**
 * The progress line of a Book as an SVG path, 24 high: one arch per Chapter, each as wide as its share of
 * the Book. What comes before the first Chapter gets one too.
 */
export function archesPath(
  chapterStarts: ReadonlyArray<number>,
  total: number,
  /** How long the line is, in the units of the path. */
  width: number,
): string {
  const inside = chapterStarts.filter((start) => start > 0 && start < total);
  const ends = [...inside, total].map((end) => (total > 0 ? end / total : 1) * width);
  return ends.reduce((path, end, at) => {
    const radius = round((end - (ends[at - 1] ?? 0)) / 2);
    return `${path}A${radius} ${ARCH} 0 0 1 ${round(end)} ${BASE}`;
  }, `M0 ${BASE}`);
}
