import { Dialog } from "@base-ui/react/dialog";
import { useLingui } from "@lingui/react/macro";
import type { Book, BookBookmark } from "@soundfold/core";
import { backdrop } from "@soundfold/design";
import { bookmarkTitle } from "@soundfold/text";
import * as Result from "effect/Result";
import { useRef, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useCommand } from "../use-command.ts";
import { useBookmarks, useCore } from "./use-player.ts";

export function BookmarkButton({ book }: { readonly book: Book }) {
  const { t } = useLingui();
  const core = useCore();
  const run = useCommand();
  const bookmarks = useBookmarks(book.id);
  const [draft, setDraft] = useState<BookBookmark>();
  if (!core?.bookmarks) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t`Add bookmark`}
        aria-haspopup="dialog"
        onClick={async () => {
          const result = await run(core.commands.player.bookmarkPosition);
          if (Result.isFailure(result) || result.success?.bookId !== book.id) return;
          const { positionSeconds } = result.success;
          setDraft(
            bookmarks?.find((bookmark) => bookmark.positionSeconds === positionSeconds) ?? {
              bookId: book.id,
              positionSeconds,
              title: bookmarkTitle(result.success),
            },
          );
        }}
      >
        <Icon name="bookmarkSimple" />
      </Button>
      {draft?.bookId === book.id && (
        <BookmarkEditor bookmark={draft} close={() => setDraft(undefined)} />
      )}
    </>
  );
}

export function BookmarkEditor({
  bookmark,
  renaming = false,
  close,
}: {
  readonly bookmark: BookBookmark;
  readonly renaming?: boolean;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [title, setTitle] = useState(bookmark.title);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop
          className="fixed inset-0 z-50 bg-(--bookmark-backdrop)"
          style={{ "--bookmark-backdrop": backdrop }}
        />
        <Dialog.Popup
          initialFocus={field}
          className="fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border bg-card p-6 text-card-foreground shadow-lg"
        >
          <Dialog.Title className="text-title">
            {renaming ? t`Rename bookmark` : t`Add bookmark`}
          </Dialog.Title>
          <form
            className="mt-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!core || !title.trim() || saving) return;
              setSaving(true);
              const result = await run(core.commands.player.saveBookmark({ ...bookmark, title }));
              setSaving(false);
              if (Result.isSuccess(result) && result.success) close();
              else setFailed(true);
            }}
          >
            <label className="block text-body">
              {t`Bookmark title`}
              <input
                ref={field}
                value={title}
                required
                onChange={(event) => setTitle(event.target.value)}
                className="mt-2 min-h-11 w-full rounded-xl border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              />
            </label>
            {failed && (
              <p role="alert" className="mt-2 text-caption text-destructive">
                {t`The bookmark change could not be saved on this device.`}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Dialog.Close render={<Button variant="secondary" />}>{t`Cancel`}</Dialog.Close>
              <Button type="submit" disabled={!title.trim() || saving}>{t`Save`}</Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
