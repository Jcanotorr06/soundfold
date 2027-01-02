import { useLingui } from "@lingui/react/macro";
import { type Book, chaptersOf, isBegun } from "@soundfold/core";
import {
  chapterText,
  clockText,
  lengthText,
  namesText,
  seriesText,
  spokenClock,
  spokenLength,
} from "@soundfold/text";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { SpokenDownloadButton, SpokenDownloadStatus } from "../downloads/download-button.tsx";
import { useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { ResumeFromDevice } from "../playback/resume-from-device.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { ItemScreen } from "./item-screen.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { PlayButton } from "./play-buttons.tsx";
import { useBookCompletion } from "./use-completion.ts";
import { useBooksLibrary } from "./use-books-library.ts";
import { useGoToAuthor } from "./use-go-to.ts";
import { useFilterParam } from "./use-library.ts";

export function BookScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const book = useBooksLibrary((library) => library.book(id));
  if (book) return <ShownBook book={book} />;
  return (
    <MissingScreen heading={t`Book`} intro={t`This Book isn't in your library.`} library="books" />
  );
}

function PlayBook({ book }: { readonly book: Book }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const place = useListening(({ bookPlaces }) => bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => library.progress(book.id));
  return (
    <PlayButton
      name={isBegun(book, place, progress) ? t`Resume` : t`Play`}
      onPlay={() => {
        if (core) void run(core.commands.player.playBook(book.id));
      }}
    />
  );
}

function ShownBook({ book }: { readonly book: Book }) {
  const { t } = useLingui();
  const { title, authors, narrators, year, durationSeconds, coverId } = book;
  const series = useBooksLibrary((library) => library.seriesOf(book)) ?? [];
  const completion = useBookCompletion(book);
  const goToAuthor = useGoToAuthor();
  const filter = useFilterParam();
  const download = useSpokenDownloadMenu();
  const chapters = chaptersOf(book);
  const readers = namesText(narrators);
  const factsWith = (length: string) => [...(year === undefined ? [] : [year]), length];
  return (
    <ItemScreen
      name={title}
      coverId={coverId}
      library="books"
      intro={namesText(authors) || undefined}
      about={
        <>
          {narrators.length > 0 && (
            <Text className="mt-2 text-body text-muted-foreground">{t`Read by ${readers}`}</Text>
          )}
          <Text
            accessibilityLabel={factsWith(spokenLength(durationSeconds)).join(", ")}
            className="mt-2 text-body text-muted-foreground"
          >
            {factsWith(lengthText(durationSeconds)).join(" · ")}
          </Text>
          <View className="mt-6 flex-row flex-wrap items-center gap-2">
            <PlayBook book={book} />
            <SpokenDownloadButton spoken={book} />
            {series.map(({ id, title: name, sequence }) => (
              <ButtonLink
                key={id}
                href={{ pathname: "/library/series/[id]", params: { id, ...filter } }}
                text={seriesText(name, sequence)}
                look="secondary"
              />
            ))}
            <WithMenu
              name={title}
              items={() => [...completion, ...goToAuthor(authors), ...download(book)]}
              className=""
            />
          </View>
          <SpokenDownloadStatus spoken={book} />
          <ResumeFromDevice item={{ kind: "book", id: book.id }} />
        </>
      }
    >
      <LoadingLine library="books" />
      {chapters.length > 0 && (
        <Text accessibilityRole="header" className="mb-2 text-title text-foreground">
          {t`Chapters`}
        </Text>
      )}
      {chapters.map((chapter, index) => {
        const name = chapterText(chapter.title, index + 1);
        return (
          <View
            key={`${chapter.startSeconds} ${chapter.title}`}
            accessible
            accessibilityLabel={`${name}, ${spokenClock(chapter.durationSeconds)}`}
            className="min-h-14 flex-row items-baseline gap-4 border-b border-border py-3"
          >
            <Text className="shrink grow text-body text-foreground">{name}</Text>
            <Text className="text-body text-muted-foreground tabular-nums">
              {clockText(chapter.durationSeconds)}
            </Text>
          </View>
        );
      })}
    </ItemScreen>
  );
}
