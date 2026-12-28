import { useLingui } from "@lingui/react/macro";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { type Order, useLibrarySearch } from "./library-search.ts";

/** Chooses the order of a view. The Tracks' table can also be sorted by its headings. */
export function SortSelect({ orders }: { readonly orders: ReadonlyArray<Order> }) {
  const { t } = useLingui();
  const [{ sort = "name" }, change] = useLibrarySearch();
  const names: Readonly<Record<Order, string>> = {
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
      value={sort}
      onChange={({ target }) => change({ sort: target.value, reversed: undefined })}
    >
      {orders.map((order) => (
        <NativeSelectOption key={order} value={order}>
          {names[order]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
