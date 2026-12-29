import { type Book, isBookFinished } from "@soundfold/core";
import { bookCompletionAction, bookCompletionDone } from "@soundfold/text";
import * as Result from "effect/Result";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useCore, useListening } from "../player/use-player.ts";
import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";
import { useBooksLibrary } from "./use-books-library.ts";

export function BookCompletionItem({ book }: { readonly book: Book }) {
  const core = useCore();
  const run = useCommand();
  const place = useListening(({ bookPlaces }) => bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => library.progress(book.id));
  if (!core) return null;
  const finished = isBookFinished(book, place, progress);
  const mark = core.commands.player.markBookFinished;
  async function change() {
    const saved = await run(mark(book.id, !finished));
    if (Result.isSuccess(saved)) announce(bookCompletionDone(!finished));
  }
  return (
    <DropdownMenuItem onClick={() => void change()}>
      {bookCompletionAction(finished)}
    </DropdownMenuItem>
  );
}
