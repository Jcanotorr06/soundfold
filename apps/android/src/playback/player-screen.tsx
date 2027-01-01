import { useLingui } from "@lingui/react/macro";
import { type Book, type EpisodeInShow, isPlaying, type Track } from "@soundfold/core";
import { basePalette, colorVariables, GLOW_REACH } from "@soundfold/design";
import { namesText } from "@soundfold/text";
import { useRouter } from "expo-router";
import { type ReactNode, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { ScopedVariables } from "uniwind";

import { ButtonLink } from "../components/button-link.tsx";
import { Icon } from "../components/icon.tsx";
import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { CoverGlow, Lit } from "../cover-light/cover-light.tsx";
import { Cover } from "../cover-light/cover.tsx";
import { useMotion } from "../device-settings.ts";
import { useDownloadMenu, useSpokenDownloadMenu } from "../downloads/use-downloads.ts";
import { EpisodeNotes } from "../library/episode-notes.tsx";
import { useAddToUpNext } from "../library/add-to-up-next.tsx";
import { UpNextList } from "../library/up-next-list.tsx";
import { FavouriteButton } from "../library/favourite-button.tsx";
import { useAddToPlaylist } from "../library/use-add-to-playlist.ts";
import { useBookCompletion, useEpisodeCompletion } from "../library/use-completion.ts";
import {
  useGoToAlbum,
  useGoToArtist,
  useGoToAuthor,
  useGoToBook,
  useGoToShow,
} from "../library/use-go-to.ts";
import { type LibraryKind, useCover } from "../library/use-library.ts";
import { useShowsLibrary } from "../library/use-shows-library.ts";
import { useTheme } from "../settings/use-theme.ts";
import { NoticeStrip } from "../shell/notice-strip.tsx";
import { BookmarkButton } from "./bookmark-editor.tsx";
import { ChaptersList } from "./chapters-list.tsx";
import { OffersInPlayer, useOffers } from "./offers.tsx";
import { ParkedCovers } from "./parked-covers.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { QueueList } from "./queue-list.tsx";
import { CurrentSpeed } from "./speed-select.tsx";
import { ResumeFromDevice, usePlaceToRecover } from "./resume-from-device.tsx";
import { SleepTimerButton } from "./sleep-timer.tsx";
import {
  useChapterName,
  useCurrentBook,
  useCurrentEpisode,
  useCurrentTrack,
  useListening,
  useStatusText,
} from "./use-player.ts";

const GUTTER = 24;

const nothing = { track: undefined, book: undefined, episode: undefined };

/** The full-screen player. */
export function PlayerScreen() {
  const { t } = useLingui();
  const router = useRouter();
  const theme = useTheme();
  const hasOffers = useOffers().length > 0;
  const current = {
    track: useCurrentTrack(),
    book: useCurrentBook(),
    episode: useCurrentEpisode(),
  };
  // What has ended steps aside, with its menu and the Parked covers, which are offered now.
  const { track, book, episode } = hasOffers ? nothing : current;
  const completion = useBookCompletion(book);
  const episodeCompletion = useEpisodeCompletion();
  const isEpisodeFinished = useShowsLibrary((library) => episode && library.isFinished(episode));
  const playing = useListening(isPlaying) ?? false;
  const addToPlaylist = useAddToPlaylist();
  const goToAlbum = useGoToAlbum("player");
  const goToArtist = useGoToArtist("player");
  const goToBook = useGoToBook("player");
  const download = useDownloadMenu();
  const downloadSpoken = useSpokenDownloadMenu();
  const goToAuthor = useGoToAuthor("player");
  const goToShow = useGoToShow("player");
  const addToUpNext = useAddToUpNext();
  const scroller = useRef<ScrollViewInstance>(null);
  const animated = useMotion();
  return (
    <Lit drifting={playing} className="flex-1">
      <ScrollView
        ref={scroller}
        // The journeys look for it, because the screen below it is still there.
        testID="player"
        // Lets a swipe down that starts at the top move the sheet that the player is in, and close it.
        nestedScrollEnabled
        className="flex-1"
        contentContainerClassName="grow px-gutter pt-safe-offset-2 pb-safe-offset-6"
      >
        <View className="flex-row justify-between">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Close the player`}
            className="-ms-3 size-12 items-center justify-center rounded-full active:bg-secondary"
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace("/");
            }}
          >
            <Icon name="caretDown" />
          </Pressable>
          <View className="flex-row items-center gap-1">
            {!hasOffers && <ParkedCovers />}
            {track && (
              <WithMenu
                name={track.title}
                items={() => [
                  ...addToPlaylist(() => [track]),
                  goToAlbum(track.albumId),
                  ...goToArtist(track.artistIds),
                  ...download({ kind: "track", id: track.id }, () => [track]),
                ]}
                className=""
              />
            )}
            {book && (
              <WithMenu
                name={book.title}
                items={() => [
                  ...completion,
                  goToBook(book.id),
                  ...goToAuthor(book.authors),
                  ...downloadSpoken(book),
                ]}
                className=""
              />
            )}
            {episode && (
              <WithMenu
                name={episode.title}
                items={() => [
                  ...addToUpNext(episode),
                  ...episodeCompletion(episode.id, isEpisodeFinished),
                  goToShow(episode.showId),
                  ...downloadSpoken(episode),
                ]}
                className=""
              />
            )}
          </View>
        </View>
        {track && <PlayingTrack track={track} />}
        {/* By its ID, so that another Book's list opens at its own Chapter. */}
        {book && (
          <PlayingBook
            key={book.id}
            book={book}
            // The way back is on the cover, which the listener scrolled away to reach the list.
            onChapter={() => scroller.current?.scrollTo({ y: 0, animated })}
          />
        )}
        {/* By its ID too, so that another Episode doesn't have the notes of this one. */}
        {episode && <PlayingEpisode key={episode.id} episode={episode} />}
        {hasOffers ? (
          <>
            <ScopedVariables variables={colorVariables(basePalette[theme])}>
              <NoticeStrip />
            </ScopedVariables>
            <OffersInPlayer />
          </>
        ) : (
          !track && !book && !episode && <NothingYet />
        )}
      </ScrollView>
    </Lit>
  );
}

/** What the player shows of a Track, a Book or an Episode. The list, or the notes, are always last. */
function Playing({
  title,
  secondLine,
  coverId,
  library,
  besideTitle,
  children,
  buttons,
  listName,
  listIcon,
  list,
  extraList,
}: {
  readonly title: string;
  readonly secondLine: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  readonly besideTitle?: ReactNode;
  /** Between the second line and the progress line. */
  readonly children?: ReactNode;
  /** Before the button that opens the list or the notes. */
  readonly buttons?: ReactNode;
  readonly listName: string;
  readonly listIcon: "queue" | "listNumbers" | "bookmarkSimple" | "article";
  /** Without one, nothing opens it. */
  readonly list: ReactNode;
  readonly extraList?: { readonly name: string; readonly content: ReactNode };
}) {
  const address = useCover(coverId, library);
  const status = useStatusText();
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const [open, showList] = useState<"main" | "extra">();
  const isListOpen = open === "main" && Boolean(list);
  const isExtraOpen = open === "extra" && Boolean(extraList);
  const size =
    isListOpen || isExtraOpen
      ? Math.min(160, height * 0.18)
      : // One more line of text leaves less for the cover, so that the buttons are still on the screen.
        Math.min(width - 2 * GUTTER, height * (children ? 0.36 : 0.42));
  return (
    <>
      {/* Text is only readable beside the glow. */}
      <View style={{ marginVertical: size * (GLOW_REACH + 0.01) }}>
        <View className="aspect-square items-center self-center" style={{ width: size }}>
          {address === undefined ? (
            <View className="size-full rounded-xs bg-secondary" />
          ) : (
            <View>
              <CoverGlow />
              <Cover source={address} name="" className="h-full" wideClassName="w-full" />
            </View>
          )}
        </View>
        <View className="absolute inset-x-0 -bottom-8">
          {/* A notice looks the same everywhere. */}
          <ScopedVariables variables={colorVariables(basePalette[theme])}>
            <NoticeStrip />
          </ScopedVariables>
        </View>
      </View>
      <View className="flex-row items-center gap-2">
        <Text accessibilityRole="header" className="min-w-0 flex-1 text-display text-foreground">
          {title}
        </Text>
        {besideTitle}
      </View>
      <Text className="mt-2 text-title text-muted-foreground">{status ?? secondLine}</Text>
      {children}
      <View className="mt-6">
        <ProgressLine />
      </View>
      <View className="mt-4">
        <PlayerControls />
      </View>
      <View className="mt-2 flex-row flex-wrap items-center justify-end gap-2">
        {buttons}
        <SleepTimerButton />
        {Boolean(list) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={listName}
            accessibilityState={{ expanded: isListOpen }}
            className={`size-12 items-center justify-center rounded-full active:bg-secondary ${isListOpen ? "bg-secondary" : ""}`}
            onPress={() => showList(isListOpen ? undefined : "main")}
          >
            <Icon name={listIcon} />
          </Pressable>
        )}
        {extraList && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={extraList.name}
            accessibilityState={{ expanded: isExtraOpen }}
            className={`size-12 items-center justify-center rounded-full active:bg-secondary ${isExtraOpen ? "bg-secondary" : ""}`}
            onPress={() => showList(isExtraOpen ? undefined : "extra")}
          >
            <Icon name="queue" />
          </Pressable>
        )}
      </View>
      {(isListOpen || isExtraOpen) && (
        <View
          className="mt-2 grow border-t border-border"
          style={{ height: Math.max(320, height * 0.5) }}
        >
          {isExtraOpen ? extraList?.content : list}
        </View>
      )}
    </>
  );
}

function PlayingTrack({ track: { id, title, artist, coverId } }: { readonly track: Track }) {
  const { t } = useLingui();
  return (
    <Playing
      title={title}
      secondLine={artist}
      coverId={coverId}
      besideTitle={<FavouriteButton kind="track" id={id} title={title} />}
      listName={t`Queue`}
      listIcon="queue"
      list={<QueueList />}
    />
  );
}

function PlayingBook({
  book,
  onChapter,
}: {
  readonly book: Book;
  /** Once the listener has chosen a Chapter. */
  readonly onChapter: () => void;
}) {
  const { t } = useLingui();
  const chapter = useChapterName();
  return (
    <Playing
      title={book.title}
      secondLine={namesText(book.authors)}
      coverId={book.coverId}
      library="books"
      buttons={
        <>
          <CurrentSpeed />
          <BookmarkButton book={book} />
        </>
      }
      listName={book.chapters.length > 0 ? t`Chapters` : t`Bookmarks`}
      listIcon={book.chapters.length > 0 ? "listNumbers" : "bookmarkSimple"}
      list={<ChaptersList book={book} onJump={onChapter} />}
    >
      {chapter !== undefined && <Text className="mt-2 text-body text-foreground">{chapter}</Text>}
      <ResumeFromDevice item={{ kind: "book", id: book.id }} />
    </Playing>
  );
}

function PlayingEpisode({
  episode: { id, showId, title, show },
}: {
  readonly episode: EpisodeInShow;
}) {
  const { t } = useLingui();
  const item = { kind: "episode", id } as const;
  const hasOffer = usePlaceToRecover(item) !== undefined;
  return (
    <Playing
      title={title}
      secondLine={show.title}
      coverId={show.coverId}
      library="shows"
      buttons={<CurrentSpeed />}
      listName={t`Notes`}
      listIcon="article"
      list={<EpisodeNotes id={id} showId={showId} inPlayer />}
      extraList={{ name: t`Up Next`, content: <UpNextList /> }}
    >
      {hasOffer && <ResumeFromDevice item={item} />}
    </Playing>
  );
}

function NothingYet() {
  const { t } = useLingui();
  return (
    <View className="mt-section gap-6">
      <NoticeStrip />
      <Text accessibilityRole="header" className="text-title text-foreground">
        {t`Nothing has been played yet.`}
      </Text>
      <ButtonLink href="/library" text={t`Go to Library`} look="primary" />
    </View>
  );
}
