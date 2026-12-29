import { useLingui } from "@lingui/react/macro";
import type { UnfinishedBook } from "@soundfold/core";

import { useListening } from "../player/use-player.ts";
import { BookTile } from "./book-grid.tsx";
import { HowFar } from "./how-far.tsx";
import { UnfinishedRow } from "./unfinished-row.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

const nothing: ReadonlyArray<UnfinishedBook> = [];

export function UnfinishedBooksRow() {
  const { t } = useLingui();
  const places = useListening(({ bookPlaces }) => bookPlaces);
  const unfinished = useBooksLibrary((library) => library.unfinished(places)) ?? nothing;
  return (
    <UnfinishedRow name={t`Unfinished Books`} items={unfinished} idOf={({ book }) => book.id}>
      {({ book, secondsLeft, share }) => (
        <BookTile book={book}>
          <HowFar share={share} secondsLeft={secondsLeft} />
        </BookTile>
      )}
    </UnfinishedRow>
  );
}
