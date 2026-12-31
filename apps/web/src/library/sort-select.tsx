import { useLingui } from "@lingui/react/macro";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { oneOf, type Order } from "./library-search.ts";

/** Chooses the order of a view or a playlist. A table can also be sorted by its headings. */
export function SortSelect({
  orders,
  value,
  onChange,
}: {
  readonly orders: ReadonlyArray<Order>;
  readonly value: Order;
  readonly onChange: (order: Order) => void;
}) {
  const { t } = useLingui();
  const names: Readonly<Record<Order, string>> = {
    playlist: t`Playlist order`,
    published: t`Recently published`,
    name: t`Name`,
    year: t`Year`,
    artist: t`Artist`,
    album: t`Album`,
    length: t`Length`,
    "recently-added": t`Recently added`,
    "recently-played": t`Recently played`,
  };
  return (
    <NativeSelect
      variant="sort"
      aria-label={t`Sort by`}
      value={value}
      onChange={({ target }) => {
        const chosen = oneOf(orders, target.value);
        if (chosen) onChange(chosen);
      }}
    >
      {orders.map((order) => (
        <NativeSelectOption key={order} value={order}>
          {names[order]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
