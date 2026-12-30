import { type ReactNode, type UIEvent, useId, useState } from "react";

import { useKeptListFocus } from "../shell/page.tsx";

/** How many covers are drawn at first, and how many more each time that the end comes near. */
const AT_ONCE = 20;

/** Covers side by side, in a row that scrolls. Without any, there is no row. */
export function CoverRow<Item>({
  name,
  items,
  idOf,
  className = "my-4",
  children,
}: {
  readonly name: string;
  readonly items: ReadonlyArray<Item>;
  readonly idOf: (item: Item) => string;
  readonly className?: string;
  readonly children: (item: Item) => ReactNode;
}) {
  const heading = useId();
  const [drawn, setDrawn] = useState(AT_ONCE);
  const keepFocus = useKeptListFocus(items.map(idOf));
  if (items.length === 0) return null;
  function drawMore({ currentTarget }: UIEvent<HTMLUListElement>) {
    const { scrollLeft, scrollWidth, clientWidth } = currentTarget;
    // It is below 0 where text goes from the other side.
    const ahead = scrollWidth - clientWidth - Math.abs(scrollLeft);
    if (ahead < clientWidth && drawn < items.length) setDrawn(drawn + AT_ONCE);
  }
  return (
    <section aria-labelledby={heading} className={className}>
      <h2 id={heading} className="text-heading">
        {name}
      </h2>
      {/* The padding keeps focus outlines whole, which scrolling would cut off. */}
      <ul className="-mx-2 mt-2 flex gap-x-covers overflow-x-auto p-2" onScroll={drawMore}>
        {items.slice(0, drawn).map((item, index) => (
          <li
            key={idOf(item)}
            // Only where some aren't drawn, which a browser can't count.
            {...(drawn < items.length && {
              "aria-setsize": items.length,
              "aria-posinset": index + 1,
            })}
            className="w-32 shrink-0"
            {...keepFocus(idOf(item))}
          >
            {children(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}
