import { Plural } from "@lingui/react/macro";
import type { BookGroup } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { GroupTile } from "./group-grid.tsx";

export function AuthorGrid({ authors }: { readonly authors: ReadonlyArray<BookGroup> }) {
  return (
    <CoverGrid items={authors}>
      {(author) => (
        <Link
          to="/library/authors/$authorId"
          params={{ authorId: author.id }}
          className={tileClassName}
        >
          <BookGroupTile group={author} />
        </Link>
      )}
    </CoverGrid>
  );
}

export function SeriesGrid({ series }: { readonly series: ReadonlyArray<BookGroup> }) {
  return (
    <CoverGrid items={series}>
      {(one) => (
        <Link
          to="/library/series/$seriesId"
          params={{ seriesId: one.id }}
          className={tileClassName}
        >
          <BookGroupTile group={one} />
        </Link>
      )}
    </CoverGrid>
  );
}

export function CollectionGrid({
  collections,
}: {
  readonly collections: ReadonlyArray<BookGroup>;
}) {
  return (
    <CoverGrid items={collections}>
      {(collection) => (
        <Link
          to="/library/collections/$collectionId"
          params={{ collectionId: collection.id }}
          className={tileClassName}
        >
          <BookGroupTile group={collection} />
        </Link>
      )}
    </CoverGrid>
  );
}

const BookGroupTile = ({ group }: { readonly group: BookGroup }) => (
  <GroupTile group={group} library="books" count={<BookCount group={group} />} />
);

export const BookCount = ({ group: { books } }: { readonly group: BookGroup }) => (
  <Plural value={books.length} one="# Book" other="# Books" />
);
