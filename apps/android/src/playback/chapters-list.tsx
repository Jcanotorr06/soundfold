import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type Book, type BookBookmark, chaptersOf, currentChapter } from "@soundfold/core";
import { chapterText, clockText, spokenClock } from "@soundfold/text";
import { useRef, useState } from "react";
import { Pressable, ScrollView, type ScrollViewInstance, View } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { BookmarkEditor } from "./bookmark-editor.tsx";
import { useBookmarks, useCore, useListening } from "./use-player.ts";

/** The Chapters of the current Book. It fills the height that it gets, and scrolls inside it. */
export function ChaptersList({
  book,
  onJump,
}: {
  readonly book: Book;
  readonly onJump: () => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const current = useListening(currentChapter);
  const chapters = chaptersOf(book);
  const bookmarks = useBookmarks(book.id);
  const [editing, setEditing] = useState<BookBookmark>();
  const list = useRef<ScrollViewInstance>(null);
  /** It opens at the current Chapter, and then stays where the listener scrolls it. */
  const hasOpened = useRef(false);
  return (
    <View className="flex-1">
      <View className="py-2">
        <Text accessibilityRole="header" className="text-title text-foreground">
          {chapters.length > 0 ? t`Chapters` : t`Bookmarks`}
        </Text>
        {chapters.length > 0 && (
          <Text className="text-caption text-muted-foreground">
            {plural(chapters.length, { one: "# Chapter", other: "# Chapters" })}
          </Text>
        )}
      </View>
      <ScrollView ref={list} nestedScrollEnabled className="flex-1">
        {bookmarks?.length ? (
          <View className={chapters.length > 0 ? "mb-2 border-b border-border pb-2" : ""}>
            {chapters.length > 0 && (
              <Text accessibilityRole="header" className="py-2 text-title text-foreground">
                {t`Bookmarks`}
              </Text>
            )}
            {bookmarks.map((bookmark) => {
              const { bookId, positionSeconds, title } = bookmark;
              return (
                <WithMenu
                  key={positionSeconds}
                  name={title}
                  className="flex-row items-center gap-2 pe-3"
                  items={() => [
                    { name: t`Rename bookmark`, onPress: () => setEditing(bookmark) },
                    {
                      name: t`Delete bookmark`,
                      destructive: true,
                      onPress: () => {
                        if (core)
                          void run(core.commands.player.removeBookmark(bookId, positionSeconds));
                      },
                    },
                  ]}
                >
                  {(openMenu) => (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${title}, ${spokenClock(positionSeconds)}`}
                      className="min-h-14 min-w-0 grow flex-row items-center gap-4 py-2 active:bg-secondary"
                      onLongPress={openMenu}
                      onPress={() => {
                        if (!core) return;
                        void run(core.commands.player.goToBookmark(bookId, positionSeconds));
                        onJump();
                      }}
                    >
                      <Text className="min-w-0 shrink grow text-body text-foreground">{title}</Text>
                      <Text className="text-caption text-muted-foreground tabular-nums">
                        {clockText(positionSeconds)}
                      </Text>
                    </Pressable>
                  )}
                </WithMenu>
              );
            })}
          </View>
        ) : (
          chapters.length === 0 && (
            <Text className="py-2 text-body text-muted-foreground">{t`No bookmarks yet.`}</Text>
          )
        )}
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
                if (!selected || hasOpened.current || bookmarks?.length) return;
                hasOpened.current = true;
                list.current?.scrollTo({ y: layout.y, animated: false });
              }}
              onPress={() => {
                if (!core) return;
                void run(core.commands.player.goToChapter(index));
                onJump();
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
      {editing && (
        <BookmarkEditor bookmark={editing} renaming close={() => setEditing(undefined)} />
      )}
    </View>
  );
}
