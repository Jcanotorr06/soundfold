import { useLingui } from "@lingui/react/macro";
import type { UnfinishedBook } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Text } from "../components/text.tsx";
import { BookLink } from "./book-grid.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

/** How wide a cover in the row is at the standard text size. */
const TILE = 128;

const nothing: ReadonlyArray<UnfinishedBook> = [];

/** The Books that were begun, side by side at the top of their library. Without any, there is no row. */
export function UnfinishedBooksRow() {
  const { t } = useLingui();
  const unfinished = useBooksLibrary((library) => library.unfinished()) ?? nothing;
  const { fontScale, width } = useWindowDimensions();
  if (unfinished.length === 0) return null;
  return (
    <View className="mb-8">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {t`Unfinished Books`}
      </Text>
      {/* It scrolls to the edges of the screen. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-gutter mt-4"
        contentContainerClassName="gap-4 px-gutter"
      >
        {unfinished.map((one) => (
          <View key={one.book.id} style={{ width: Math.min(TILE * fontScale, width * 0.6) }}>
            <Unfinished {...one} />
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Unfinished({ book, positionSeconds, share }: UnfinishedBook) {
  const { t } = useLingui();
  const seconds = Math.max(0, book.durationSeconds - positionSeconds);
  const [length, spoken] = [lengthText(seconds), spokenLength(seconds)];
  return (
    <BookLink book={book} spoken={t`${spoken} left`}>
      <View className="mt-2 h-1 overflow-hidden rounded-full bg-secondary">
        <View className="h-1 bg-primary" style={{ width: `${share * 100}%` }} />
      </View>
      <Text className="mt-1 text-caption text-muted-foreground">{t`${length} left`}</Text>
    </BookLink>
  );
}
