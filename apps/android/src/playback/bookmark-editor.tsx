import { useLingui } from "@lingui/react/macro";
import type { Book, BookBookmark } from "@soundfold/core";
import { bookmarkTitle } from "@soundfold/text";
import * as Result from "effect/Result";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { Dialog } from "../components/dialog.tsx";
import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { useCore } from "./use-player.ts";

export function BookmarkButton({ book }: { readonly book: Book }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const [draft, setDraft] = useState<BookBookmark>();
  if (!core?.bookmarks) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Add bookmark`}
        className="size-12 items-center justify-center rounded-full active:bg-secondary"
        onPress={async () => {
          const result = await run(core.commands.player.bookmarkPosition);
          if (Result.isFailure(result) || result.success?.bookId !== book.id) return;
          const { positionSeconds } = result.success;
          setDraft({ bookId: book.id, positionSeconds, title: bookmarkTitle(result.success) });
        }}
      >
        <Icon name="bookmarkSimple" />
      </Pressable>
      {draft && <BookmarkEditor bookmark={draft} close={() => setDraft(undefined)} />}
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
  const disabled = !title.trim() || saving;
  const save = async () => {
    if (!core || disabled) return;
    setSaving(true);
    const result = await run(core.commands.player.saveBookmark({ ...bookmark, title }));
    setSaving(false);
    if (Result.isSuccess(result) && result.success) close();
    else setFailed(true);
  };
  return (
    <Dialog title={renaming ? t`Rename bookmark` : t`Add bookmark`} close={close}>
      <Text className="mt-4 text-body text-foreground">{t`Bookmark title`}</Text>
      <TextInput
        accessibilityLabel={t`Bookmark title`}
        value={title}
        onChangeText={setTitle}
        onSubmitEditing={() => void save()}
        returnKeyType="done"
        className="mt-2 min-h-12 rounded-xl border border-input bg-background px-3 py-2 font-sans text-body text-foreground"
      />
      {failed && (
        <Text accessibilityLiveRegion="polite" className="mt-2 text-caption text-destructive">
          {t`The bookmark change could not be saved on this device.`}
        </Text>
      )}
      <View className="mt-6 flex-row flex-wrap justify-end gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Cancel`}
          onPress={close}
          className="min-h-12 justify-center rounded-full bg-secondary px-4"
        >
          <Text className="text-body text-foreground">{t`Cancel`}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Save`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => void save()}
          className={`min-h-12 justify-center rounded-full bg-primary px-4 ${disabled ? "opacity-50" : ""}`}
        >
          <Text className="text-body text-primary-foreground">{t`Save`}</Text>
        </Pressable>
      </View>
    </Dialog>
  );
}
