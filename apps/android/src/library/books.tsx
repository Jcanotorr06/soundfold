import { useLingui } from "@lingui/react/macro";
import { type LibraryOrder, libraryOrders } from "@soundfold/core";
import { type ReactNode, useRef, useState } from "react";

import { BookGrid } from "./book-grid.tsx";
import { AuthorGrid, CollectionGrid, SeriesGrid } from "./book-group-grid.tsx";
import { LibraryTop, SortRow, ViewHeader, type ViewProps } from "./library-views.tsx";
import { UnfinishedBooksRow } from "./unfinished-books.tsx";
import { useShownLibrary } from "./use-library.ts";

type BookView = "all" | "authors" | "series" | "collections";

/** The library of Books, below what `children` draws. */
export function Books({ children }: { readonly children: ReactNode }) {
  const { t } = useLingui();
  const [view, setView] = useState<BookView>("all");
  const [order, setOrder] = useState<LibraryOrder>("name");
  const scrolledRef = useRef(0);
  const header = (
    <>
      <LibraryTop
        library="books"
        heading={children}
        row={<UnfinishedBooksRow />}
        view={view}
        views={[
          { value: "all", label: t`All` },
          { value: "authors", label: t`Authors` },
          { value: "series", label: t`Series` },
          { value: "collections", label: t`Collections` },
        ]}
        scrolledRef={scrolledRef}
        onChange={(chosen) => {
          setView(chosen);
          // Each view starts in its usual order.
          setOrder("name");
        }}
      />
      <SortRow orders={libraryOrders} order={order} onChange={setOrder} />
    </>
  );
  // Another order starts at its top.
  switch (view) {
    case "all":
      return <AllBooks key={order} order={order} header={header} />;
    case "authors":
      return <Authors key={order} order={order} header={header} />;
    case "series":
      return <Series key={order} order={order} header={header} />;
    case "collections":
      return <Collections key={order} order={order} header={header} />;
  }
}

function AllBooks({ order, header }: ViewProps) {
  const { t } = useLingui();
  const books = useShownLibrary("books", (library) => library.books(order)) ?? [];
  return (
    <BookGrid
      books={books}
      header={
        <ViewHeader
          library="books"
          above={header}
          isEmpty={books.length === 0}
          empty={t`There are no Books on your server yet.`}
        />
      }
    />
  );
}

function Authors({ order, header }: ViewProps) {
  const { t } = useLingui();
  const authors = useShownLibrary("books", (library) => library.authors(order)) ?? [];
  const hasBooks = useShownLibrary("books", (library) => library.books("name").length > 0);
  return (
    <AuthorGrid
      authors={authors}
      header={
        <ViewHeader
          library="books"
          above={header}
          isEmpty={authors.length === 0}
          empty={
            hasBooks
              ? t`None of your Books names its author.`
              : t`There are no Books on your server yet.`
          }
        />
      }
    />
  );
}

function Series({ order, header }: ViewProps) {
  const { t } = useLingui();
  const series = useShownLibrary("books", (library) => library.series(order)) ?? [];
  return (
    <SeriesGrid
      series={series}
      header={
        <ViewHeader
          library="books"
          above={header}
          isEmpty={series.length === 0}
          empty={t`None of your Books is in a series.`}
        />
      }
    />
  );
}

function Collections({ order, header }: ViewProps) {
  const { t } = useLingui();
  const collections = useShownLibrary("books", (library) => library.collections(order)) ?? [];
  return (
    <CollectionGrid
      collections={collections}
      header={
        <ViewHeader
          library="books"
          above={header}
          isEmpty={collections.length === 0}
          empty={t`There are no collections on your server yet.`}
        />
      }
    />
  );
}
