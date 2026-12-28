import type { Virtualizer } from "@tanstack/react-virtual";

/** How high the rows of a list were when it was last left, so that coming back finds the same place. */
const kept = new WeakMap<
  object,
  { readonly shape: string; readonly heights: ReadonlyMap<number, number> }
>();

/** Those of a list that is drawn in the same shape, such as as many columns of the same width. */
export function keptHeights(list: object, shape: string) {
  const last = kept.get(list);
  return last?.shape === shape ? last.heights : undefined;
}

export function keepHeights(
  list: object,
  shape: string,
  virtualizer: Pick<Virtualizer<Window, Element>, "takeSnapshot">,
) {
  const heights = virtualizer.takeSnapshot().map(({ index, size }) => [index, size] as const);
  kept.set(list, { shape, heights: new Map(heights) });
}
