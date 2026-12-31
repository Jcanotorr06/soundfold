import { observeWindowOffset, useWindowVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useRef } from "react";

import { keepHeights, keptHeights } from "./kept-heights.ts";
import { usePlace } from "./use-place.ts";
import { useSteadyPlace } from "./use-steady-place.ts";

declare module "react" {
  // React's types leave CSS variables out.
  interface CSSProperties {
    readonly [variable: `--${string}`]: string;
  }
}

/** Between two rows, in pixels. */
const GAP = 32;

const observeCurrentOffset: typeof observeWindowOffset = (instance, changed) => {
  const stop = observeWindowOffset(instance, changed);
  // The router can restore the new page's position between render and this subscription.
  if (instance.scrollElement) changed(instance.scrollElement.scrollY, false);
  return stop;
};

const idOf = ({ id }: { readonly id: string }) => id;

/** Covers side by side. Only the rows near the window are drawn, so that a large library stays quick. */
export function CoverGrid<Item extends { readonly id: string }>({
  items,
  children,
}: {
  readonly items: ReadonlyArray<Item>;
  readonly children: (item: Item) => ReactNode;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const list = useRef<HTMLUListElement>(null);
  const { columns, columnWidth, top } = usePlace(list);

  const shape = `${columns} × ${columnWidth}`;
  const known = keptHeights(items, shape);
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: columns === 0 ? 0 : Math.ceil(items.length / columns),
    // A cover, and about three lines of text. Each row is measured once it is drawn.
    estimateSize: (row) => known?.get(row) ?? columnWidth + 80,
    gap: GAP,
    overscan: 3,
    scrollMargin: top,
    observeElementOffset: observeCurrentOffset,
  });
  useEffect(() => () => keepHeights(items, shape, virtualizer), [virtualizer, items, shape]);
  useSteadyPlace(virtualizer, { items, keyOf: idOf, columns, top });
  const rows = virtualizer.getVirtualItems();
  const [first, last] = [rows[0], rows.at(-1)];
  const start = (first?.index ?? 0) * columns;
  const shown = last ? items.slice(start, (last.index + 1) * columns) : [];
  return (
    <ul
      ref={list}
      className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-x-covers gap-y-8 pt-(--above) pb-(--below)"
      style={{
        // The room that the other rows take.
        "--above": `${first ? first.start - top : 0}px`,
        "--below": `${last ? virtualizer.getTotalSize() + top - last.end : 0}px`,
      }}
    >
      {shown.map((item, index) => (
        <li
          key={item.id}
          className="relative"
          aria-setsize={items.length}
          aria-posinset={start + index + 1}
          {...(index % columns === 0
            ? { ref: virtualizer.measureElement, "data-index": (start + index) / columns }
            : {})}
        >
          {children(item)}
        </li>
      ))}
    </ul>
  );
}

/** What every link in a grid of covers looks like. */
export const tileClassName =
  "block rounded-xs focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";

/** A round button in the corner of a cover. */
export const CoverCorner = ({ children }: { readonly children: ReactNode }) => (
  <div className="absolute end-2 top-2 rounded-full bg-background">{children}</div>
);
