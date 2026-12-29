import type { Book } from "@soundfold/core";
import { namesText } from "@soundfold/text";
import { useRouter } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { CoverGrid } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useBookCompletion } from "./use-book-completion.ts";
import { useGoToAuthor, useGoToBook } from "./use-go-to.ts";

/** Books side by side, on a screen of their own or on that of an author, a series or a collection. */
export function BookGrid({
  books,
  header,
}: {
  readonly books: ReadonlyArray<Book>;
  readonly header: ReactElement;
}) {
  return (
    <CoverGrid items={books} header={header}>
      {(book) => <BookLink book={book} />}
    </CoverGrid>
  );
}

export function BookLink({
  book,
  spoken = "",
  children,
}: {
  readonly book: Book;
  /** What a screen reader says for `children`. */
  readonly spoken?: string;
  /** More about it, below its author. */
  readonly children?: ReactNode;
}) {
  const { id, title, authors, coverId } = book;
  const router = useRouter();
  const goToBook = useGoToBook();
  const goToAuthor = useGoToAuthor();
  const completion = useBookCompletion(book);
  const names = namesText(authors);
  return (
    <WithMenu
      name={title}
      items={() => [...completion, goToBook(id), ...goToAuthor(authors)]}
      className="relative"
      belowCover
    >
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={[title, names, spoken].filter(Boolean).join(", ")}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/books/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={coverId} library="books" />
          <Text className="mt-3 pe-9 text-body text-foreground">{title}</Text>
          <Text className="pe-9 text-caption text-muted-foreground">{names}</Text>
          {children}
        </Pressable>
      )}
    </WithMenu>
  );
}
