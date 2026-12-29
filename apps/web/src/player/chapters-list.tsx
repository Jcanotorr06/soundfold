import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type Book, chaptersOf, currentChapter } from "@soundfold/core";
import { chapterText } from "@soundfold/text";
import { type ReactNode, useEffect, useRef } from "react";

import { Length } from "../library/length.tsx";
import { useCommand } from "../use-command.ts";
import { SidePanel } from "./side-panel.tsx";
import { useCore, useListening } from "./use-player.ts";

const HEADING = "chapters-heading";

/**
 * The Chapters of the current Book. It fills the height that it gets, and scrolls inside it. Use the ID of
 * the Book as its key, so that another Book's list opens at its own Chapter.
 */
export function ChaptersList({
  book,
  close,
}: {
  readonly book: Book;
  /** The button that closes it, where it has one of its own. */
  readonly close?: ReactNode;
}) {
  const run = useCommand();
  const core = useCore();
  const current = useListening(currentChapter);
  const chapters = chaptersOf(book);
  const box = useRef<HTMLOListElement>(null);
  // Opens at the current Chapter of its Book, and then stays where the listener scrolls it.
  useEffect(() => {
    const row = box.current?.querySelector("[aria-current=true]");
    // Only the list scrolls, and not the page around it.
    if (box.current && row instanceof HTMLElement) box.current.scrollTop = row.offsetTop;
  }, []);
  return (
    <section aria-labelledby={HEADING} className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-1 ps-4 pe-2">
        <div className="min-w-0 grow py-2">
          <h2 id={HEADING} className="text-title">
            <Trans>Chapters</Trans>
          </h2>
          <p className="text-caption text-muted-foreground">
            <Plural value={chapters.length} one="# Chapter" other="# Chapters" />
          </p>
        </div>
        {close}
      </div>
      <ol ref={box} className="relative min-h-0 grow overflow-y-auto overscroll-contain px-2">
        {chapters.map(({ title, startSeconds, durationSeconds }, index) => (
          <li key={`${startSeconds} ${title}`}>
            <button
              type="button"
              aria-current={index === current}
              className="flex min-h-14 w-full items-center gap-3 rounded-sm px-2 py-2 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:font-bold"
              onClick={() => {
                if (core) void run(core.commands.player.goToChapter(index));
              }}
            >
              <span className="min-w-0 grow text-body">{chapterText(title, index + 1)}</span>
              <span className="shrink-0 text-caption whitespace-nowrap text-muted-foreground tabular-nums">
                <Length seconds={durationSeconds} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function ChaptersPanel({
  book,
  close,
}: {
  readonly book: Book;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  return (
    <SidePanel name={t`Chapters`} closeName={t`Close the Chapters`} close={close}>
      {(closeButton) => <ChaptersList book={book} close={closeButton} />}
    </SidePanel>
  );
}
