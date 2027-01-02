import { useLingui } from "@lingui/react/macro";
import type { AlbumOrder, EpisodeOrder, LibraryOrder } from "@soundfold/core";
import type { ReactElement, ReactNode, RefObject } from "react";
import { View } from "react-native";

import { Select } from "../components/select.tsx";
import { Text } from "../components/text.tsx";
import { ChoiceRow } from "./choice-row.tsx";
import { FilterRow, useHasNoneDownloaded, useNothingDownloaded } from "./downloaded-filter.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { type LibraryKind, useLibrary } from "./use-library.ts";

/** What each view gets: its order, and what is above its list and scrolls with it. */
export interface ViewProps<Order = LibraryOrder> {
  readonly order: Order;
  readonly header: ReactElement;
}

/** The top of a library: its heading, a row of what to go on with, and its views to choose from. */
export function LibraryTop<Name extends string>({
  library,
  heading,
  row,
  view,
  views,
  scrolledRef,
  onChange,
}: {
  readonly library?: LibraryKind;
  readonly heading: ReactNode;
  readonly row: ReactNode;
  readonly view: Name;
  readonly views: ReadonlyArray<{ readonly value: Name; readonly label: string }>;
  /** How far the row of views has scrolled. */
  readonly scrolledRef: RefObject<number>;
  readonly onChange: (view: Name) => void;
}) {
  const { t } = useLingui();
  return (
    <View className="px-gutter pt-safe-offset-16 pb-4">
      {heading}
      <View className="mt-8">
        <LoadingLine library={library} />
        {row}
        <ChoiceRow
          name={t`View`}
          testID="views"
          look="underline"
          value={view}
          options={views}
          scrolledRef={scrolledRef}
          onChange={onChange}
        />
      </View>
    </View>
  );
}

interface SortProps<Order> {
  readonly orders: ReadonlyArray<Order>;
  readonly order: Order;
  readonly onChange: (order: Order) => void;
}

/** Chooses the order of a view. */
function SortSelect<Order extends AlbumOrder | EpisodeOrder>({
  orders,
  order,
  onChange,
}: SortProps<Order>) {
  const { t } = useLingui();
  const names: Readonly<Record<AlbumOrder | EpisodeOrder, string>> = {
    published: t`Recently published`,
    name: t`Name`,
    year: t`Year`,
    "recently-added": t`Recently added`,
    "recently-played": t`Recently played`,
  };
  return (
    <Select
      name={t`Sort by`}
      look="sort"
      value={order}
      options={orders.map((one) => ({ value: one, label: names[one] }))}
      onChange={onChange}
    />
  );
}

/** The **Downloaded** filter and the order of a view on a line of their own, below the views. */
export function SortRow<Order extends AlbumOrder | EpisodeOrder>(props: SortProps<Order>) {
  return (
    <FilterRow>
      <SortSelect {...props} />
    </FilterRow>
  );
}

/** What is above a view, which says so once it is certain that there is nothing in it. */
export function ViewHeader({
  library = "music",
  above,
  isEmpty,
  empty,
}: {
  readonly library?: LibraryKind;
  readonly above: ReactElement;
  readonly isEmpty: boolean;
  readonly empty: string;
}) {
  const isWhole = useLibrary(library, ({ state }) => state.getState().status === "whole");
  const nothingDownloaded = useNothingDownloaded();
  const hasNoneDownloaded = useHasNoneDownloaded(library);
  return (
    <>
      {above}
      {((isEmpty && isWhole) || hasNoneDownloaded) && (
        <Text className="px-gutter text-title text-muted-foreground">
          {nothingDownloaded ?? empty}
        </Text>
      )}
    </>
  );
}
