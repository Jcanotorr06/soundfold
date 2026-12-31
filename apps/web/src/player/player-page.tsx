import { Trans, useLingui } from "@lingui/react/macro";
import { type Book, type EpisodeInShow, isPlaying, type Track } from "@soundfold/core";
import { basePalette } from "@soundfold/design";
import { namesText } from "@soundfold/text";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button, buttonVariants } from "#components/ui/button.tsx";
import { MenuButton } from "#components/with-menu.tsx";

import { Colors } from "../cover-light/colors.tsx";
import { CoverGlow, Lit } from "../cover-light/cover-light.tsx";
import { Cover } from "../cover-light/cover.tsx";
import { AddToPlaylistItem } from "../library/add-to-playlist-items.tsx";
import { BookCompletionItem, EpisodeCompletionItem } from "../library/completion-items.tsx";
import { EpisodeNotes } from "../library/episode-notes.tsx";
import { AddToUpNextItems } from "../library/add-to-up-next.tsx";
import { UpNextList } from "../library/up-next-list.tsx";
import { FavouriteButton } from "../library/favourite-button.tsx";
import { GoToAuthorItems } from "../library/go-to-author-items.tsx";
import { GoToBookItem } from "../library/go-to-book-item.tsx";
import { GoToShowItem } from "../library/go-to-show-item.tsx";
import { GoToArtistItems } from "../library/go-to-artist-items.tsx";
import { GoToAlbumItem } from "../library/track-menu-items.tsx";
import { type LibraryKind, useCoverSource } from "../library/use-library.ts";
import { useTheme } from "../settings/use-theme.ts";
import { NoticeStrip } from "../shell/notice-strip.tsx";
import { useKeptFocus } from "../shell/page.tsx";
import { BookmarkButton } from "./bookmark-editor.tsx";
import { ChaptersList } from "./chapters-list.tsx";
import { OffersInPlayer, useOffers } from "./offers.tsx";
import { ParkedCovers } from "./parked-covers.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { QueueList } from "./queue-list.tsx";
import { CurrentSpeed } from "./speed-select.tsx";
import { ResumeFromDevice } from "./resume-from-device.tsx";
import { SleepTimerButton } from "./sleep-timer.tsx";
import {
  useChapterName,
  useCurrentBook,
  useCurrentEpisode,
  useCurrentTrack,
  useListening,
  useStatusText,
} from "./use-player.ts";
import { Volume } from "./volume.tsx";

const nothing = { track: undefined, book: undefined, episode: undefined };

/** The full-screen player. It fills the window by itself, without the navigation and the bottom bar. */
export function PlayerPage() {
  const { t } = useLingui();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const hasOffers = useOffers().length > 0;
  const current = {
    track: useCurrentTrack(),
    book: useCurrentBook(),
    episode: useCurrentEpisode(),
  };
  // What has ended steps aside, with its menu and the Parked covers, which are offered now.
  const { track, book, episode } = hasOffers ? nothing : current;
  const playing = useListening(isPlaying) ?? false;
  const theme = useTheme();
  const name = t`Player`;
  return (
    <Lit fillsWindow drifting={playing} className="min-h-dvh">
      {/* The glow goes past the edges of a narrow window. */}
      <main className="overflow-x-clip px-gutter py-4 wrap-anywhere">
        <title>{t`${name} · Soundfold`}</title>
        {/* Not the Track's title, because it has focus and a screen reader would read the next one. */}
        <h1 tabIndex={-1} className="sr-only">
          {name}
        </h1>
        <div className="flex justify-between">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Close the player`}
            onClick={() => {
              if (canGoBack) router.history.back();
              else void router.navigate({ to: "/" });
            }}
          >
            <Icon name="caretDown" />
          </Button>
          <div className="flex items-center gap-2">
            {!hasOffers && <ParkedCovers />}
            {track && (
              <MenuButton
                name={track.title}
                items={
                  <>
                    <AddToPlaylistItem tracks={() => [track]} />
                    <GoToAlbumItem albumId={track.albumId} />
                    <GoToArtistItems artistIds={track.artistIds} />
                  </>
                }
              />
            )}
            {book && (
              <MenuButton
                name={book.title}
                items={
                  <>
                    <BookCompletionItem book={book} />
                    <GoToBookItem bookId={book.id} />
                    <GoToAuthorItems names={book.authors} />
                  </>
                }
              />
            )}
            {episode && (
              <MenuButton
                name={episode.title}
                items={
                  <>
                    <AddToUpNextItems episode={episode} />
                    <EpisodeCompletionItem episode={episode} />
                    <GoToShowItem showId={episode.showId} />
                  </>
                }
              />
            )}
          </div>
        </div>
        <div className="mx-auto max-w-xl">
          {track && <PlayingTrack track={track} />}
          {/* By its ID, so that another Book's list opens at its own Chapter. */}
          {book && <PlayingBook key={book.id} book={book} />}
          {/* By its ID too, so that another Episode doesn't have the notes of this one. */}
          {episode && <PlayingEpisode key={episode.id} episode={episode} />}
          {hasOffers ? (
            <>
              <Colors colors={basePalette[theme]}>
                <NoticeStrip />
              </Colors>
              <OffersInPlayer />
            </>
          ) : (
            !track && !book && !episode && <NothingYet />
          )}
        </div>
      </main>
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
  const source = useCoverSource(coverId, library);
  const status = useStatusText();
  const theme = useTheme();
  const [open, showList] = useState<"main" | "extra">();
  const isListOpen = open === "main" && Boolean(list);
  const isExtraOpen = open === "extra" && Boolean(extraList);
  const part = useKeptFocus<HTMLDivElement>();
  return (
    // The glow reaches 16% past the cover, and text is only readable beside it.
    <div
      ref={part}
      className={
        isListOpen || isExtraOpen
          ? "[--cover:min(18dvh,10rem)]"
          : "[--cover:min(42dvh,26rem,calc(100vw-2*var(--spacing-gutter)))]"
      }
    >
      <div className="relative my-[calc(var(--cover)*0.17)]">
        <div className="relative isolate mx-auto w-max">
          <CoverGlow />
          {source ? (
            <Cover
              source={source.address}
              name=""
              className="h-(--cover)"
              wideClassName="w-(--cover)"
            />
          ) : (
            <div className="size-(--cover) rounded-xs bg-secondary" />
          )}
        </div>
        <div className="absolute inset-x-0 -bottom-8">
          {/* A notice looks the same everywhere. */}
          <Colors colors={basePalette[theme]}>
            <NoticeStrip />
          </Colors>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-display text-balance">{title}</p>
        {besideTitle}
      </div>
      <p className="mt-2 text-title text-muted-foreground">{status ?? secondLine}</p>
      {children}
      <div className="mt-6">
        <ProgressLine />
      </div>
      <div className="mt-4">
        <PlayerControls />
      </div>
      <div className="mx-auto mt-6 flex max-w-96 flex-wrap items-center justify-end gap-2">
        <div className="grow">
          <Volume />
        </div>
        {buttons}
        <SleepTimerButton />
        {Boolean(list) && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={listName}
            aria-expanded={isListOpen}
            onClick={() => showList(isListOpen ? undefined : "main")}
          >
            <Icon name={listIcon} />
          </Button>
        )}
        {extraList && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={extraList.name}
            aria-expanded={isExtraOpen}
            onClick={() => showList(isExtraOpen ? undefined : "extra")}
          >
            <Icon name="queue" />
          </Button>
        )}
      </div>
      {isListOpen && <div className="mt-4 h-[max(50dvh,20rem)] border-t">{list}</div>}
      {isExtraOpen && (
        <div className="mt-4 h-[max(50dvh,20rem)] border-t">{extraList?.content}</div>
      )}
    </div>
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

function PlayingBook({ book }: { readonly book: Book }) {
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
      list={<ChaptersList book={book} />}
    >
      {chapter !== undefined && <p className="mt-2 text-body">{chapter}</p>}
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
      <ResumeFromDevice item={{ kind: "episode", id }} />
    </Playing>
  );
}

function NothingYet() {
  return (
    <>
      <NoticeStrip />
      <p className="mt-section text-title text-muted-foreground">
        <Trans>Nothing has been played yet.</Trans>
      </p>
      <p className="mt-6">
        <Link to="/library" className={buttonVariants()}>
          <Trans>Go to Library</Trans>
        </Link>
      </p>
    </>
  );
}
