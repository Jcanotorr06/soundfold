import { Trans, useLingui } from "@lingui/react/macro";
import { type Book, chaptersOf, isBegun } from "@soundfold/core";
import { chapterText, lengthText, namesText, seriesText, spokenLength } from "@soundfold/text";
import { Link, useParams } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";
import { MenuButton } from "#components/with-menu.tsx";

import { ResumeFromDevice } from "../player/resume-from-device.tsx";
import { useCore, useListening } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { BookCompletionItem } from "./completion-items.tsx";
import { GoToAuthorItems } from "./go-to-author-items.tsx";
import { ItemPage } from "./item-page.tsx";
import { Length } from "./length.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingPage } from "./missing-page.tsx";
import { PlayOrResume } from "./play-buttons.tsx";
import { useBooksLibrary } from "./use-books-library.ts";

export function BookPage() {
  const { t } = useLingui();
  const { bookId } = useParams({ from: "/library/books/$bookId" });
  const book = useBooksLibrary((library) => library.book(bookId));
  if (book) return <ShownBook book={book} />;
  return <MissingPage name={t`Book`} intro={t`This Book isn't in your library.`} library="books" />;
}

function PlayButton({ book }: { readonly book: Book }) {
  const run = useCommand();
  const core = useCore();
  const place = useListening(({ bookPlaces }) => bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => library.progress(book.id));
  return (
    <PlayOrResume
      begun={isBegun(book, place, progress)}
      onPlay={() => {
        if (core) void run(core.commands.player.playBook(book.id));
      }}
    />
  );
}

function ShownBook({ book }: { readonly book: Book }) {
  const { title, authors, narrators, year, durationSeconds, coverId } = book;
  const series = useBooksLibrary((library) => library.seriesOf(book)) ?? [];
  const chapters = chaptersOf(book);
  const readers = namesText(narrators);
  return (
    <ItemPage
      name={title}
      coverId={coverId}
      library="books"
      intro={namesText(authors) || undefined}
      about={
        <>
          {narrators.length > 0 && (
            <p className="mt-2 text-body text-muted-foreground">
              <Trans>Read by {readers}</Trans>
            </p>
          )}
          <p className="mt-2 text-body text-muted-foreground">
            {year}
            {year !== undefined && " · "}
            <span aria-hidden>{lengthText(durationSeconds)}</span>
            <span className="sr-only">{spokenLength(durationSeconds)}</span>
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <PlayButton book={book} />
            {series.map(({ id, title: name, sequence }) => (
              <Link
                key={id}
                to="/library/series/$seriesId"
                params={{ seriesId: id }}
                className={buttonVariants({ variant: "secondary" })}
              >
                {seriesText(name, sequence)}
              </Link>
            ))}
            <MenuButton
              name={title}
              items={
                <>
                  <BookCompletionItem book={book} />
                  <GoToAuthorItems names={authors} />
                </>
              }
            />
          </div>
          <ResumeFromDevice item={{ kind: "book", id: book.id }} />
        </>
      }
    >
      <LoadingLine library="books" />
      {chapters.length > 0 && (
        <section>
          <h2 className="mb-2 text-title">
            <Trans>Chapters</Trans>
          </h2>
          <ol>
            {chapters.map((chapter, index) => (
              <li
                key={`${chapter.startSeconds} ${chapter.title}`}
                className="flex min-h-14 items-baseline gap-4 border-b py-3 last:border-0"
              >
                <span className="min-w-0 grow text-body">
                  {chapterText(chapter.title, index + 1)}
                </span>
                <span className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">
                  <Length seconds={chapter.durationSeconds} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </ItemPage>
  );
}
