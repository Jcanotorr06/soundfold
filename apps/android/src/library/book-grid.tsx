import type { Book } from "@soundfold/core";
import { kindText, namesText } from "@soundfold/text";
import { useRouter } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { Pressable } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Name } from "../components/text.tsx";
import { useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import { CoverGrid } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useBookCompletion } from "./use-completion.ts";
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

/** What the menu of a Book holds, once it opens. */
export function useBookMenu(book: Book) {
  const goToBook = useGoToBook();
  const goToAuthor = useGoToAuthor();
  const completion = useBookCompletion(book);
  const download = useSpokenDownloadMenu();
  return () => [...completion, goToBook(book.id), ...goToAuthor(book.authors), ...download(book)];
}

export function BookLink({
  book,
  isMixed = false,
  spoken = "",
  children,
}: {
  readonly book: Book;
  /** Among other Mediums, it says that it is a Book. */
  readonly isMixed?: boolean;
  /** What a screen reader says for `children`. */
  readonly spoken?: string;
  /** More about it, below its author. */
  readonly children?: ReactNode;
}) {
  const { id, title, authors, coverId } = book;
  const router = useRouter();
  const menu = useBookMenu(book);
  const names = namesText(authors);
  const by = isMixed ? kindText("book", names) : names;
  return (
    <WithMenu name={title} items={menu} className="relative" belowCover>
      {(openMenu) => (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={[title, by, spoken].filter(Boolean).join(", ")}
          className="active:opacity-80"
          onPress={() => router.push({ pathname: "/library/books/[id]", params: { id } })}
          onLongPress={openMenu}
        >
          <LibraryCover coverId={coverId} library="books" />
          <Name className="mt-3 pe-9 text-body text-foreground">{title}</Name>
          {isMixed ? (
            <KindLine kind="book" more={names} belowCover />
          ) : (
            <Name className="text-caption text-muted-foreground">{by}</Name>
          )}
          {children}
        </Pressable>
      )}
    </WithMenu>
  );
}
