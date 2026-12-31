import type { Virtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useReducer, useRef } from "react";

interface List<Item> {
  readonly items: ReadonlyArray<Item>;
  readonly keyOf: (item: Item, index: number) => string;
  readonly columns: number;
  /** Where it starts on the page. */
  readonly top: number;
  /** What the listener asked to see. */
  readonly asked: string;
}

/**
 * Keeps what the listener looks at where it is while the library changes around it. Call it in every list
 * whose rows are drawn only near the window. At the top of the list, what is new appears there.
 *
 * Another order or filter is no change of the library. The address holds those, and `asked` any others.
 */
export function useSteadyPlace<Item>(
  virtualizer: Pick<
    Virtualizer<Window, Element>,
    "getVirtualItems" | "measurementsCache" | "scrollOffset"
  >,
  { asked = "", ...list }: Omit<List<Item>, "asked"> & { readonly asked?: string },
) {
  const drawn = useRef<List<Item> & { readonly rows: ReadonlyArray<Row> }>(undefined);
  const [, drawAgain] = useReducer((times: number) => times + 1, 0);
  useLayoutEffect(() => {
    const before = drawn.current;
    const now = {
      ...list,
      asked: `${location.pathname}${location.search} ${asked}`,
      rows: virtualizer.getVirtualItems().map(({ index, start, end }) => ({ index, start, end })),
    };
    drawn.current = now;
    if (!before || before.items === now.items) return;
    if (before.asked !== now.asked || before.columns !== now.columns) return;
    const offset = virtualizer.scrollOffset ?? 0;
    if (offset <= before.top) return;
    const moved = movedBy(before, now, offset, virtualizer.measurementsCache);
    if (Math.abs(moved) < 1) return;
    // Here, before the browser paints, so that nothing is seen to jump.
    scrollWindow(virtualizer, offset + moved);
    drawAgain();
  });
}

/** The virtualizer would otherwise hear of it only after the next paint. */
function scrollWindow(virtualizer: Pick<Virtualizer<Window, Element>, "scrollOffset">, to: number) {
  scrollTo({ top: to, behavior: "instant" });
  virtualizer.scrollOffset = scrollY;
}

interface Row {
  readonly index: number;
  readonly start: number;
  readonly end: number;
}

/** How far the first item in the window that is still there has moved, in pixels. */
function movedBy<Item>(
  before: List<Item> & { readonly rows: ReadonlyArray<Row> },
  now: List<Item>,
  offset: number,
  rowsNow: ReadonlyArray<Row>,
) {
  for (const { index, start, end } of before.rows) {
    if (end <= offset) continue;
    const first = index * before.columns;
    for (const [at, item] of before.items.slice(first, first + before.columns).entries()) {
      const key = before.keyOf(item, first + at);
      const found = now.items.findIndex((one, position) => now.keyOf(one, position) === key);
      const row = found < 0 ? undefined : rowsNow[Math.floor(found / now.columns)];
      if (row) return row.start - start;
    }
  }
  return 0;
}
