import { Trans } from "@lingui/react/macro";
import type { Book } from "@soundfold/core";
import { namesText } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { GoToAuthorItems } from "./go-to-author-items.tsx";
import { LibraryCover } from "./library-cover.tsx";

/** Books side by side, on a page of their own or on that of an author, a series or a collection. */
export function BookGrid({ books }: { readonly books: ReadonlyArray<Book> }) {
  return <CoverGrid items={books}>{(book) => <BookTile book={book} />}</CoverGrid>;
}

export function BookTile({
  book: { id, title, authors, coverId },
  children,
}: {
  readonly book: Book;
  /** More about it, below its author. */
  readonly children?: ReactNode;
}) {
  return (
    <WithMenu
      name={title}
      className="relative"
      // Beside the text. The margin is as large as the item is wide, and so is the cover.
      buttonClassName="absolute -end-3 top-1 mt-[100%]"
      items={
        <>
          <DropdownMenuItem render={<Link to="/library/books/$bookId" params={{ bookId: id }} />}>
            <Trans>Go to Book</Trans>
          </DropdownMenuItem>
          <GoToAuthorItems names={authors} />
        </>
      }
    >
      <Link to="/library/books/$bookId" params={{ bookId: id }} className={tileClassName}>
        <LibraryCover coverId={coverId} library="books" />
        <span className="mt-3 block pe-8 text-body">{title}</span>
        <span className="block pe-8 text-caption text-muted-foreground">{namesText(authors)}</span>
        {children}
      </Link>
    </WithMenu>
  );
}
