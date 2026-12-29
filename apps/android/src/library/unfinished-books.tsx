import { useLingui } from "@lingui/react/macro";
import type { UnfinishedBook } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";

import { Text } from "../components/text.tsx";
import { useListening } from "../playback/use-player.ts";
import { BookLink } from "./book-grid.tsx";
import { HeardLine } from "./heard-line.tsx";
import { UnfinishedRow } from "./unfinished-row.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

const nothing: ReadonlyArray<UnfinishedBook> = [];

export function UnfinishedBooksRow() {
  const { t } = useLingui();
  const places = useListening(({ bookPlaces }) => bookPlaces);
  const unfinished = useBooksLibrary((library) => library.unfinished(places)) ?? nothing;
  return (
    <UnfinishedRow name={t`Unfinished Books`} items={unfinished} idOf={({ book }) => book.id}>
      {(one) => <Unfinished {...one} />}
    </UnfinishedRow>
  );
}

function Unfinished({ book, secondsLeft, share }: UnfinishedBook) {
  const { t } = useLingui();
  const [length, spoken] = [lengthText(secondsLeft), spokenLength(secondsLeft)];
  return (
    <BookLink book={book} spoken={t`${spoken} left`}>
      <HeardLine share={share} className="mt-2" />
      <Text className="mt-1 text-caption text-muted-foreground">{t`${length} left`}</Text>
    </BookLink>
  );
}
