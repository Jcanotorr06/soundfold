import { type Book, type Episode, isFinished, type SpokenItem } from "@soundfold/core";
import { completionAction, completionDone } from "@soundfold/text";
import * as Result from "effect/Result";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useCore, useListening } from "../player/use-player.ts";
import { announce } from "../shell/announcer.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { useBooksLibrary } from "./use-books-library.ts";
import { useShowsLibrary } from "./use-shows-library.ts";

function CompletionItem({
  item,
  finished,
}: {
  readonly item: SpokenItem;
  readonly finished: boolean;
}) {
  const core = useCore();
  const run = useCommand();
  if (!core) return null;
  const mark = core.commands.player.markFinished;
  async function change() {
    const saved = await run(mark(item, !finished));
    if (Result.isSuccess(saved)) announce(completionDone(!finished));
    // A list of what is unfinished lets the item go, and focus with it.
    if (document.activeElement === document.body) focusPage();
  }
  return (
    <DropdownMenuItem onClick={() => void change()}>{completionAction(finished)}</DropdownMenuItem>
  );
}

export function BookCompletionItem({ book }: { readonly book: Book }) {
  const place = useListening(({ bookPlaces }) => bookPlaces.get(book.id));
  const progress = useBooksLibrary((library) => library.progress(book.id));
  return (
    <CompletionItem
      item={{ kind: "book", id: book.id }}
      finished={isFinished(book, place, progress)}
    />
  );
}

export function EpisodeCompletionItem({ episode }: { readonly episode: Episode }) {
  const finished = useShowsLibrary((library) => library.isFinished(episode)) ?? false;
  return <CompletionItem item={{ kind: "episode", id: episode.id }} finished={finished} />;
}
