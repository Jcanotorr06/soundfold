import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type Book, type BookBookmark, chaptersOf, currentChapter } from "@soundfold/core";
import { chapterText } from "@soundfold/text";
import * as Result from "effect/Result";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { Length } from "../library/length.tsx";
import { useCommand } from "../use-command.ts";
import { BookmarkEditor } from "./bookmark-editor.tsx";
import { SidePanel } from "./side-panel.tsx";
import { useBookmarks, useCore, useListening } from "./use-player.ts";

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
  const bookmarks = useBookmarks(book.id);
  const [editing, setEditing] = useState<BookBookmark>();
  const heading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // With no bookmarks above it, open at the current Chapter.
  useEffect(() => {
    if (box.current?.querySelector("[data-bookmarks]")) return;
    const row = box.current?.querySelector("[aria-current=true]");
    // Only the list scrolls, and not the page around it.
    if (box.current && row instanceof HTMLElement) box.current.scrollTop = row.offsetTop;
  }, []);
  return (
    <section aria-labelledby={HEADING} className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-1 ps-4 pe-2">
        <div className="min-w-0 grow py-2">
          <h2 ref={heading} id={HEADING} tabIndex={-1} className="text-title">
            {chapters.length > 0 ? <Trans>Chapters</Trans> : <Trans>Bookmarks</Trans>}
          </h2>
          {chapters.length > 0 && (
            <p className="text-caption text-muted-foreground">
              <Plural value={chapters.length} one="# Chapter" other="# Chapters" />
            </p>
          )}
        </div>
        {close}
      </div>
      <div ref={box} className="relative min-h-0 grow overflow-y-auto overscroll-contain px-2">
        {bookmarks?.length ? (
          <div data-bookmarks className={chapters.length > 0 ? "mb-2 border-b pb-2" : ""}>
            {chapters.length > 0 && (
              <h3 className="px-2 py-2 text-title">
                <Trans>Bookmarks</Trans>
              </h3>
            )}
            <ul>
              {bookmarks.map((bookmark) => {
                const { bookId, positionSeconds, title } = bookmark;
                return (
                  <li key={positionSeconds}>
                    <WithMenu
                      name={title}
                      className="flex items-center"
                      items={
                        <>
                          <DropdownMenuItem onClick={() => setEditing(bookmark)}>
                            <Trans>Rename bookmark</Trans>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={async () => {
                              if (!core) return;
                              const result = await run(
                                core.commands.player.removeBookmark(bookId, positionSeconds),
                              );
                              if (Result.isSuccess(result) && result.success)
                                heading.current?.focus();
                            }}
                          >
                            <Trans>Delete bookmark</Trans>
                          </DropdownMenuItem>
                        </>
                      }
                    >
                      <button
                        type="button"
                        className="flex min-h-14 min-w-0 grow items-center gap-3 rounded-sm px-2 py-2 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        onClick={() => {
                          if (core)
                            void run(core.commands.player.goToBookmark(bookId, positionSeconds));
                        }}
                      >
                        <span className="min-w-0 grow text-body wrap-anywhere">{title}</span>
                        <span className="shrink-0 text-caption whitespace-nowrap text-muted-foreground tabular-nums">
                          <Length seconds={positionSeconds} />
                        </span>
                      </button>
                    </WithMenu>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          chapters.length === 0 && (
            <p className="px-2 py-2 text-body text-muted-foreground">
              <Trans>No bookmarks yet.</Trans>
            </p>
          )
        )}
        {chapters.length > 0 && (
          <ol>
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
        )}
      </div>
      {editing && (
        <BookmarkEditor bookmark={editing} renaming close={() => setEditing(undefined)} />
      )}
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
  const hasChapters = book.chapters.length > 0;
  return (
    <SidePanel
      name={hasChapters ? t`Chapters` : t`Bookmarks`}
      closeName={hasChapters ? t`Close the Chapters` : t`Close the Bookmarks`}
      close={close}
    >
      {(closeButton) => <ChaptersList book={book} close={closeButton} />}
    </SidePanel>
  );
}
