import { type Book, isBookFinished } from "@soundfold/core";
import { bookCompletionAction } from "@soundfold/text";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useCore, useListening } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useBooksLibrary } from "./use-books-library.ts";

export function BookCompletionItem({ book }: { readonly book: Book }) {
  const core = useCore();
  const run = useCommand();
  const place = useListening(({ bookPlaces }) => bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => library.progress(book.id));
  if (!core) return null;
  const finished = isBookFinished(book, place, progress);
  return (
    <DropdownMenuItem
      onClick={() => void run(core.commands.player.markBookFinished(book.id, !finished))}
    >
      {bookCompletionAction(finished)}
    </DropdownMenuItem>
  );
}
