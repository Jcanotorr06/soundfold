import { useLingui } from "@lingui/react/macro";
import type { BookGroup } from "@soundfold/core";
import { useParams } from "@tanstack/react-router";

import { BookGrid } from "./book-grid.tsx";
import { BookCount } from "./book-group-grid.tsx";
import { ItemPage } from "./item-page.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingPage } from "./missing-page.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

export function AuthorPage() {
  const { t } = useLingui();
  const { authorId } = useParams({ from: "/library/authors/$authorId" });
  const author = useBooksLibrary((library) => library.author(authorId));
  return (
    <GroupPage group={author} name={t`Author`} missing={t`This author isn't in your library.`} />
  );
}

export function SeriesPage() {
  const { t } = useLingui();
  const { seriesId } = useParams({ from: "/library/series/$seriesId" });
  const series = useBooksLibrary((library) => library.oneSeries(seriesId));
  return (
    <GroupPage group={series} name={t`Series`} missing={t`This series isn't in your library.`} />
  );
}

export function CollectionPage() {
  const { t } = useLingui();
  const { collectionId } = useParams({ from: "/library/collections/$collectionId" });
  const collection = useBooksLibrary((library) => library.collection(collectionId));
  return (
    <GroupPage
      group={collection}
      name={t`Collection`}
      missing={t`This collection isn't in your library.`}
    />
  );
}

function GroupPage({
  group,
  name,
  missing,
}: {
  readonly group: BookGroup | undefined;
  /** What it is, for when it isn't there. */
  readonly name: string;
  readonly missing: string;
}) {
  if (!group) return <MissingPage name={name} intro={missing} library="books" />;
  return (
    <ItemPage
      name={group.title}
      coverId={group.pictureId}
      library="books"
      // The cover of one of its Books says nothing about the others.
      colorless={group.coverId === undefined}
      wide
      about={
        <p className="mt-2 text-body text-muted-foreground">
          <BookCount group={group} />
        </p>
      }
    >
      <LoadingLine library="books" />
      <BookGrid books={group.books} />
    </ItemPage>
  );
}
