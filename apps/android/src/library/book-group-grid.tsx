import { plural } from "@lingui/core/macro";
import type { BookGroup } from "@soundfold/core";
import { type Href, useRouter } from "expo-router";
import type { ReactElement } from "react";

import { CoverGrid } from "./cover-grid.tsx";
import { GroupLink } from "./group-grid.tsx";

export const bookCount = ({ books }: BookGroup) =>
  plural(books.length, { one: "# Book", other: "# Books" });

export const AuthorGrid = ({
  authors,
  header,
}: {
  readonly authors: ReadonlyArray<BookGroup>;
  readonly header: ReactElement;
}) => (
  <BookGroupGrid
    groups={authors}
    header={header}
    pageOf={(id) => ({ pathname: "/library/authors/[id]", params: { id } })}
  />
);

export const SeriesGrid = ({
  series,
  header,
}: {
  readonly series: ReadonlyArray<BookGroup>;
  readonly header: ReactElement;
}) => (
  <BookGroupGrid
    groups={series}
    header={header}
    pageOf={(id) => ({ pathname: "/library/series/[id]", params: { id } })}
  />
);

export const CollectionGrid = ({
  collections,
  header,
}: {
  readonly collections: ReadonlyArray<BookGroup>;
  readonly header: ReactElement;
}) => (
  <BookGroupGrid
    groups={collections}
    header={header}
    pageOf={(id) => ({ pathname: "/library/collections/[id]", params: { id } })}
  />
);

function BookGroupGrid({
  groups,
  header,
  pageOf,
}: {
  readonly groups: ReadonlyArray<BookGroup>;
  readonly header: ReactElement;
  readonly pageOf: (id: string) => Href;
}) {
  const router = useRouter();
  return (
    <CoverGrid items={groups} header={header}>
      {(group) => (
        <GroupLink
          group={group}
          library="books"
          count={bookCount(group)}
          onPress={() => router.push(pageOf(group.id))}
        />
      )}
    </CoverGrid>
  );
}
