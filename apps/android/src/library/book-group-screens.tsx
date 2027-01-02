import { useLingui } from "@lingui/react/macro";
import type { BookGroup } from "@soundfold/core";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { BookGrid } from "./book-grid.tsx";
import { bookCount } from "./book-group-grid.tsx";
import { NothingDownloaded, PageFilter } from "./downloaded-filter.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { useBooksLibrary } from "./use-books-library.ts";
import { AuthorPageContext } from "./use-go-to.ts";
import { useShownLibrary } from "./use-library.ts";

export function AuthorScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const author = useBooksLibrary((library) => library.author(id));
  const shown = useShownLibrary("books", (library) => library.author(id));
  return (
    <AuthorPageContext value={id}>
      <GroupScreen
        group={author}
        books={shown?.books ?? []}
        heading={t`Author`}
        missing={t`This author isn't in your library.`}
      />
    </AuthorPageContext>
  );
}

export function SeriesScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const series = useBooksLibrary((library) => library.oneSeries(id));
  const shown = useShownLibrary("books", (library) => library.oneSeries(id));
  return (
    <GroupScreen
      group={series}
      books={shown?.books ?? []}
      heading={t`Series`}
      missing={t`This series isn't in your library.`}
    />
  );
}

export function CollectionScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const collection = useBooksLibrary((library) => library.collection(id));
  const shown = useShownLibrary("books", (library) => library.collection(id));
  return (
    <GroupScreen
      group={collection}
      books={shown?.books ?? []}
      heading={t`Collection`}
      missing={t`This collection isn't in your library.`}
    />
  );
}

function GroupScreen({
  group,
  books,
  heading,
  missing,
}: {
  readonly group: BookGroup | undefined;
  /** Those of it that are shown. */
  readonly books: BookGroup["books"];
  /** What it is, for when it isn't there. */
  readonly heading: string;
  readonly missing: string;
}) {
  if (!group) return <MissingScreen heading={heading} intro={missing} library="books" />;
  return (
    <BookGrid
      books={books}
      header={
        <>
          <ItemHeader
            name={group.title}
            coverId={group.pictureId}
            library="books"
            // The cover of one of its Books says nothing about the others.
            colorless={group.coverId === undefined}
            about={
              <>
                <Text className="mt-2 text-body text-muted-foreground">{bookCount({ books })}</Text>
                <PageFilter />
              </>
            }
          />
          <View className="px-gutter pb-6">
            <LoadingLine library="books" />
            <NothingDownloaded of={books} />
          </View>
        </>
      }
    />
  );
}
