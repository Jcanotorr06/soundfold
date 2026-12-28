import { useLingui } from "@lingui/react/macro";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import type { Order } from "./library-search.ts";

/** Chooses the order of a view or a playlist. A table can also be sorted by its headings. */
export function SortSelect({
  orders,
  value,
  onChange,
}: {
  readonly orders: ReadonlyArray<Order>;
  readonly value: Order;
  /** Nothing else can be chosen, but the browser gives plain text. */
  readonly onChange: (order: string) => void;
}) {
  const { t } = useLingui();
  const names: Readonly<Record<Order, string>> = {
    playlist: t`Playlist order`,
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
      aria-label={t`Sort by`}
      value={value}
      onChange={({ target }) => onChange(target.value)}
    >
      {orders.map((order) => (
        <NativeSelectOption key={order} value={order}>
          {names[order]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
