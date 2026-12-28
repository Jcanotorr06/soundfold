import { Trans, useLingui } from "@lingui/react/macro";
import { libraryOrders } from "@soundfold/core";

import { AuthorGrid, CollectionGrid, SeriesGrid } from "./book-group-grid.tsx";
import { BookGrid } from "./book-grid.tsx";
import { bookViews, oneOf, useLibrarySearch } from "./library-search.ts";
import { OneList, ViewTabs } from "./library-views.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { UnfinishedBooksRow } from "./unfinished-books.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

/** The library of Books. */
export function Books() {
  const { t } = useLingui();
  const [{ view }] = useLibrarySearch();
  return (
    <>
      <LoadingLine library="books" />
      <UnfinishedBooksRow />
      <ViewTabs
        shown={oneOf(bookViews, view) ?? "all"}
        views={[
          { view: "all", name: t`All`, Content: AllBooks },
          { view: "authors", name: t`Authors`, Content: Authors },
          { view: "series", name: t`Series`, Content: Series },
          { view: "collections", name: t`Collections`, Content: Collections },
        ]}
      />
    </>
  );
}

function useOrder() {
  const [{ sort }] = useLibrarySearch();
  return oneOf(libraryOrders, sort) ?? "name";
}

function AllBooks() {
  const order = useOrder();
  const books = useBooksLibrary((library) => library.books(order)) ?? [];
  return (
    <OneList
      library="books"
      orders={libraryOrders}
      isEmpty={books.length === 0}
      empty={<NoBooks />}
    >
      <BookGrid books={books} />
    </OneList>
  );
}

function Authors() {
  const order = useOrder();
  const authors = useBooksLibrary((library) => library.authors(order)) ?? [];
  const hasBooks = useBooksLibrary((library) => library.books("name").length > 0);
  return (
    <OneList
      library="books"
      orders={libraryOrders}
      isEmpty={authors.length === 0}
      empty={hasBooks ? <Trans>None of your Books names its author.</Trans> : <NoBooks />}
    >
      <AuthorGrid authors={authors} />
    </OneList>
  );
}

function Series() {
  const order = useOrder();
  const series = useBooksLibrary((library) => library.series(order)) ?? [];
  return (
    <OneList
      library="books"
      orders={libraryOrders}
      isEmpty={series.length === 0}
      empty={<Trans>None of your Books is in a series.</Trans>}
    >
      <SeriesGrid series={series} />
    </OneList>
  );
}

function Collections() {
  const order = useOrder();
  const collections = useBooksLibrary((library) => library.collections(order)) ?? [];
  return (
    <OneList
      library="books"
      orders={libraryOrders}
      isEmpty={collections.length === 0}
      empty={<Trans>There are no collections on your server yet.</Trans>}
    >
      <CollectionGrid collections={collections} />
    </OneList>
  );
}

const NoBooks = () => <Trans>There are no Books on your server yet.</Trans>;
