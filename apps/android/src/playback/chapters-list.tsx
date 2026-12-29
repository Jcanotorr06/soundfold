import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type Book, chaptersOf, currentChapter } from "@soundfold/core";
import { chapterText, clockText, spokenClock } from "@soundfold/text";
import { useRef } from "react";
import { Pressable, ScrollView, type ScrollViewInstance, View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/** The Chapters of the current Book. It fills the height that it gets, and scrolls inside it. */
export function ChaptersList({
  book,
  onChapter,
}: {
  readonly book: Book;
  readonly onChapter: () => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const current = useListening(currentChapter);
  const chapters = chaptersOf(book);
  const list = useRef<ScrollViewInstance>(null);
  /** It opens at the current Chapter, and then stays where the listener scrolls it. */
  const hasOpened = useRef(false);
  return (
    <View className="flex-1">
      <View className="py-2">
        <Text accessibilityRole="header" className="text-title text-foreground">
          {t`Chapters`}
        </Text>
        <Text className="text-caption text-muted-foreground">
          {plural(chapters.length, { one: "# Chapter", other: "# Chapters" })}
        </Text>
      </View>
      <ScrollView ref={list} nestedScrollEnabled className="flex-1">
        {chapters.map(({ title, startSeconds, durationSeconds }, index) => {
          const name = chapterText(title, index + 1);
          const selected = index === current;
          return (
            <Pressable
              key={`${startSeconds} ${title}`}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${spokenClock(durationSeconds)}`}
              accessibilityState={{ selected }}
              className="min-h-14 flex-row items-center gap-4 py-2 active:bg-secondary"
              onLayout={({ nativeEvent: { layout } }) => {
                if (!selected || hasOpened.current) return;
                hasOpened.current = true;
                list.current?.scrollTo({ y: layout.y, animated: false });
              }}
              onPress={() => {
                if (!core) return;
                void run(core.commands.player.goToChapter(index));
                onChapter();
              }}
            >
              <Text
                className={`shrink grow text-body text-foreground ${selected ? "font-bold" : ""}`}
              >
                {name}
              </Text>
              <Text className="text-caption text-muted-foreground tabular-nums">
                {clockText(durationSeconds)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
