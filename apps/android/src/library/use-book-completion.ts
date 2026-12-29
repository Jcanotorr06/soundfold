import { type Book, isBookFinished } from "@soundfold/core";
import { bookCompletionAction } from "@soundfold/text";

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
  return [
    {
      name: bookCompletionAction(finished),
      onPress: () => void run(core.commands.player.markBookFinished(book.id, !finished)),
    },
  ];
}
