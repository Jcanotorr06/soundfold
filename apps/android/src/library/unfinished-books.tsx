import { useLingui } from "@lingui/react/macro";
import type { UnfinishedBook } from "@soundfold/core";

import { Text } from "../components/text.tsx";
import { useListening } from "../playback/use-player.ts";
import { BookLink } from "./book-grid.tsx";
import { CoverRow } from "./cover-row.tsx";
import { HeardLine } from "./heard-line.tsx";
import { useTimeLeft } from "./use-episode-length.ts";
import { useShownLibrary } from "./use-library.ts";

const nothing: ReadonlyArray<UnfinishedBook> = [];

export function UnfinishedBooksRow() {
  const { t } = useLingui();
  const places = useListening(({ bookPlaces }) => bookPlaces);
  const unfinished = useShownLibrary("books", (library) => library.unfinished(places)) ?? nothing;
  return (
    <CoverRow name={t`Unfinished Books`} items={unfinished} idOf={({ book }) => book.id}>
      {(one) => <Unfinished {...one} />}
    </CoverRow>
  );
}

function Unfinished({ book, secondsLeft, share }: UnfinishedBook) {
  const { shown, spoken } = useTimeLeft()(secondsLeft);
  return (
    <BookLink book={book} spoken={spoken}>
      <HeardLine share={share} className="mt-2" />
      <Text className="mt-1 text-caption text-muted-foreground">{shown}</Text>
    </BookLink>
  );
}
