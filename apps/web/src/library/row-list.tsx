import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useRef } from "react";

import { useKeptListFocus } from "../shell/page.tsx";
import { keepHeights, keptHeights } from "./kept-heights.ts";
import { usePlace } from "./use-place.ts";
import { useSteadyPlace } from "./use-steady-place.ts";

const idOf = ({ id }: { readonly id: string }) => id;

/** Items below each other. Only the rows near the window are drawn, because there can be thousands. */
export function RowList<Item extends { readonly id: string }>({
  name,
  asked,
  items,
  children,
}: {
  /** Tells the list from others, so that going back finds the same place in it. */
  readonly name: string;
  /** What the listener chose to see in it, where the address doesn't say so. */
  readonly asked?: string;
  readonly items: ReadonlyArray<Item>;
  readonly children: (item: Item) => ReactNode;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const list = useRef<HTMLUListElement>(null);
  const { top, width } = usePlace(list);
  const shape = `${width}`;
  // By a name, because the list changes while it is shown, such as every few seconds while an Episode plays.
  const known = keptHeights(name, shape);
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: width === 0 ? 0 : items.length,
    // A title and the line below it. Each row is measured once it is drawn.
    estimateSize: (index) => known?.get(index) ?? 73,
    overscan: 5,
    scrollMargin: top,
    initialOffset: () => scrollY,
    getItemKey: (index) => items[index]?.id ?? index,
  });
  useEffect(() => () => keepHeights(name, shape, virtualizer), [virtualizer, name, shape]);
  useSteadyPlace(virtualizer, { items, keyOf: idOf, columns: 1, top, asked: `${name} ${asked}` });
  const keepFocus = useKeptListFocus(items.map(({ id }) => id));
  const rows = virtualizer.getVirtualItems();
  const [first, last] = [rows[0], rows.at(-1)];
  return (
    <ul
      ref={list}
      className="mt-4 pt-(--above) pb-(--below)"
      style={{
        "--above": `${first ? first.start - top : 0}px`,
        "--below": `${last ? virtualizer.getTotalSize() + top - last.end : 0}px`,
      }}
    >
      {rows.map(({ index, key }) => {
        const item = items[index];
        return (
          item && (
            <li
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              aria-setsize={items.length}
              aria-posinset={index + 1}
              className="border-b"
              {...keepFocus(item.id)}
            >
              {children(item)}
            </li>
          )
        );
      })}
    </ul>
  );
}

/** What a row of the list opens or plays, before its buttons. */
export const rowClassName =
  "-mx-2 flex min-h-14 min-w-0 flex-1 items-center gap-4 rounded-sm px-2 py-3 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring";
