import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "#components/ui/tabs.tsx";

import {
  type BookView,
  type LibraryView,
  oneOf,
  type Order,
  useLibrarySearch,
} from "./library-search.ts";
import { SortSelect } from "./sort-select.tsx";
import { type LibraryKind, useLibrary } from "./use-library.ts";

/** The views of a library, one below each of its tabs. */
export function ViewTabs<View extends LibraryView | BookView>({
  views,
  shown,
}: {
  readonly views: ReadonlyArray<{
    readonly view: View;
    readonly name: string;
    readonly Content: () => ReactNode;
  }>;
  readonly shown: View;
}) {
  const { t } = useLingui();
  const [, change] = useLibrarySearch();
  return (
    <Tabs
      className="mt-4"
      value={shown}
      // Each view starts in its usual order.
      onValueChange={(view) => change({ view, sort: undefined, reversed: undefined })}
    >
      <TabsList aria-label={t`View`} className="-mx-3">
        {views.map(({ view, name }) => (
          <TabsTrigger key={view} value={view} variant="underline">
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      {views.map(({ view, Content }) => (
        <TabsContent key={view} value={view} tabIndex={-1}>
          <Content />
        </TabsContent>
      ))}
    </Tabs>
  );
}

/** A view that has one list: how it is sorted, and what is in it, or that there is nothing. */
export function OneList({
  library = "music",
  orders,
  isEmpty,
  empty,
  children,
}: {
  readonly library?: LibraryKind;
  readonly orders: ReadonlyArray<Order>;
  readonly isEmpty: boolean;
  readonly empty: ReactNode;
  readonly children: ReactNode;
}) {
  const [{ sort }, change] = useLibrarySearch();
  const isWhole = useLibrary(library, ({ state }) => state.getState().status === "whole");
  return (
    <>
      <div className="mt-4 flex justify-end">
        <SortSelect
          orders={orders}
          value={oneOf(orders, sort) ?? "name"}
          onChange={(chosen) => change({ sort: chosen, reversed: undefined })}
        />
      </div>
      {isEmpty
        ? isWhole && <p className="mt-6 text-title text-muted-foreground">{empty}</p>
        : children}
    </>
  );
}
