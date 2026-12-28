import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { keepHeights, keptHeights } from "./kept-heights.ts";

declare module "react" {
  // React's types leave CSS variables out.
  interface CSSProperties {
    readonly [variable: `--${string}`]: string;
  }
}

/** Between two rows, in pixels. */
const GAP = 32;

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
  const [layout, setLayout] = useState({ columns: 0, width: 0, top: 0 });

  // The CSS decides how many columns fit, which also depends on the text size.
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return undefined;
    function measure() {
      if (!element) return;
      const columns = getComputedStyle(element).gridTemplateColumns.split(" ");
      const top = Math.round(element.getBoundingClientRect().top + scrollY);
      const next = { columns: columns.length, width: Number.parseFloat(columns[0] ?? "0"), top };
      setLayout((last) =>
        last.columns === next.columns && last.width === next.width && last.top === next.top
          ? last
          : next,
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { columns, width, top } = layout;
  const shape = `${columns} × ${width}`;
  const known = keptHeights(items, shape);
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: columns === 0 ? 0 : Math.ceil(items.length / columns),
    // A cover, and about three lines of text. Each row is measured once it is drawn.
    estimateSize: (row) => known?.get(row) ?? width + 80,
    gap: GAP,
    overscan: 3,
    scrollMargin: top,
    initialOffset: () => scrollY,
  });
  useEffect(() => () => keepHeights(items, shape, virtualizer), [virtualizer, items, shape]);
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
