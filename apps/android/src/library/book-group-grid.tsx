import { plural } from "@lingui/core/macro";
import type { BookGroup } from "@soundfold/core";
import { type Href, useRouter } from "expo-router";
import type { ReactElement } from "react";

import { CoverGrid } from "./cover-grid.tsx";
import { GroupLink } from "./group-grid.tsx";
import { type DownloadedParam, useFilterParam } from "./use-library.ts";

export const bookCount = ({ books }: Pick<BookGroup, "books">) =>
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
    pageOf={(params) => ({ pathname: "/library/authors/[id]", params })}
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
    pageOf={(params) => ({ pathname: "/library/series/[id]", params })}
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
    pageOf={(params) => ({ pathname: "/library/collections/[id]", params })}
  />
);

function BookGroupGrid({
  groups,
  header,
  pageOf,
}: {
  readonly groups: ReadonlyArray<BookGroup>;
  readonly header: ReactElement;
  readonly pageOf: (params: { readonly id: string } & DownloadedParam) => Href;
}) {
  const router = useRouter();
  const filter = useFilterParam();
  return (
    <CoverGrid items={groups} header={header}>
      {(group) => (
        <GroupLink
          group={group}
          library="books"
          count={bookCount(group)}
          onPress={() => router.push(pageOf({ id: group.id, ...filter }))}
        />
      )}
    </CoverGrid>
  );
}
