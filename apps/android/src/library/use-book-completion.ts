import { type Book, isBookFinished } from "@soundfold/core";
import { bookCompletionAction, bookCompletionDone } from "@soundfold/text";
import * as Result from "effect/Result";
import { AccessibilityInfo } from "react-native";

import type { MenuItem } from "../components/menu.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useBooksLibrary } from "./use-books-library.ts";

export function useBookCompletion(book: Book | undefined): MenuItem[] {
  const core = useCore();
  const run = useCommand();
  const place = useListening(({ bookPlaces }) => book && bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => book && library.progress(book.id));
  if (!book || !core) return [];
  const finished = isBookFinished(book, place, progress);
  const mark = core.commands.player.markBookFinished;
  const id = book.id;
  async function change() {
    const saved = await run(mark(id, !finished));
    if (Result.isSuccess(saved))
      AccessibilityInfo.announceForAccessibility(bookCompletionDone(!finished));
  }
  return [
    {
      name: bookCompletionAction(finished),
      onPress: () => void change(),
    },
  ];
}
