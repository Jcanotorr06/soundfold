import type { Virtualizer } from "@tanstack/react-virtual";

type Heights = { readonly shape: string; readonly heights: ReadonlyMap<number, number> };

/** How high the rows of a list were when it was last left, so that coming back finds the same place. */
const kept = new WeakMap<object, Heights>();
/** The same for lists that are known by a name, because what is in them changes while they are shown. */
const keptByName = new Map<string, Heights>();

/** Those of a list that is drawn in the same shape, such as as many columns of the same width. */
export function keptHeights(list: object | string, shape: string) {
  const last = typeof list === "string" ? keptByName.get(list) : kept.get(list);
  return last?.shape === shape ? last.heights : undefined;
}

export function keepHeights(
  list: object | string,
  shape: string,
  virtualizer: Pick<Virtualizer<Window, Element>, "takeSnapshot">,
) {
  const sizes = virtualizer.takeSnapshot().map(({ index, size }) => [index, size] as const);
  const heights = { shape, heights: new Map(sizes) };
  if (typeof list === "string") keptByName.set(list, heights);
  else kept.set(list, heights);
}
