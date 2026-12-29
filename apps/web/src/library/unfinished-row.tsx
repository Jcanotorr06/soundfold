import type { ReactNode } from "react";

/** What was begun, side by side at the top of its library. Without any, there is no row. */
export function UnfinishedRow<Item>({
  name,
  items,
  idOf,
  children,
}: {
  readonly name: string;
  readonly items: ReadonlyArray<Item>;
  readonly idOf: (item: Item) => string;
  readonly children: (item: Item) => ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={HEADING} className="my-4">
      <h2 id={HEADING} className="text-heading">
        {name}
      </h2>
      {/* The padding keeps focus outlines whole, which scrolling would cut off. */}
      <ul className="-mx-2 mt-2 flex gap-x-covers overflow-x-auto p-2">
        {items.map((item) => (
          <li key={idOf(item)} className="w-32 shrink-0">
            {children(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}

const HEADING = "unfinished-heading";
