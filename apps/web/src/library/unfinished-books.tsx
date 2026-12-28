import { Trans } from "@lingui/react/macro";
import type { UnfinishedBook } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";

import { BookTile } from "./book-grid.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

const HEADING = "unfinished-books-heading";

const nothing: ReadonlyArray<UnfinishedBook> = [];

/** The Books that were begun, side by side at the top of their library. Without any, there is no row. */
export function UnfinishedBooksRow() {
  const unfinished = useBooksLibrary((library) => library.unfinished()) ?? nothing;
  if (unfinished.length === 0) return null;
  return (
    <section aria-labelledby={HEADING} className="my-4">
      <h2 id={HEADING} className="text-heading">
        <Trans>Unfinished Books</Trans>
      </h2>
      {/* The padding keeps focus outlines whole, which scrolling would cut off. */}
      <ul className="-mx-2 mt-2 flex gap-x-covers overflow-x-auto p-2">
        {unfinished.map(({ book, positionSeconds, share }) => (
          <li key={book.id} className="w-32 shrink-0">
            <BookTile book={book}>
              {/* The words below it say the same. */}
              <span
                aria-hidden
                data-slot="progress"
                className="mt-2 block h-1 overflow-hidden rounded-full bg-secondary"
                style={{ "--heard": `${share * 100}%` }}
              >
                <span className="block h-full w-(--heard) bg-primary" />
              </span>
              <span className="mt-1 block text-caption text-muted-foreground">
                <TimeLeft seconds={Math.max(0, book.durationSeconds - positionSeconds)} />
              </span>
            </BookTile>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TimeLeft({ seconds }: { readonly seconds: number }) {
  const [length, spoken] = [lengthText(seconds), spokenLength(seconds)];
  return (
    <>
      <span aria-hidden>
        <Trans>{length} left</Trans>
      </span>
      <span className="sr-only">
        <Trans>{spoken} left</Trans>
      </span>
    </>
  );
}
