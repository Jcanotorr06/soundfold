import { type Book, type EpisodeOfShow, isFinished, type SpokenItem } from "@soundfold/core";
import { completionAction, completionDone } from "@soundfold/text";
import * as Result from "effect/Result";
import { AccessibilityInfo } from "react-native";

import type { MenuItem } from "../components/menu.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useBooksLibrary } from "./use-books-library.ts";

/** The menu item that marks a Book or an Episode as finished or unfinished. */
function useCompletion() {
  const core = useCore();
  const run = useCommand();
  return (item: SpokenItem, finished: boolean): MenuItem[] => {
    if (!core) return [];
    const mark = core.commands.player.markFinished;
    async function change() {
      const saved = await run(mark(item, !finished));
      if (Result.isSuccess(saved))
        AccessibilityInfo.announceForAccessibility(completionDone(!finished));
    }
    return [{ name: completionAction(finished), onPress: () => void change() }];
  };
}

export function useBookCompletion(book: Book | undefined): MenuItem[] {
  const completion = useCompletion();
  const place = useListening(({ bookPlaces }) => book && bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => book && library.progress(book.id));
  return book ? completion({ kind: "book", id: book.id }, isFinished(book, place, progress)) : [];
}

export function useEpisodeCompletion() {
  const completion = useCompletion();
  return ({ id, heard }: Pick<EpisodeOfShow, "id" | "heard">) =>
    completion({ kind: "episode", id }, heard?.finished ?? false);
}
