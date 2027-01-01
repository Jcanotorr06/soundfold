import { useLingui } from "@lingui/react/macro";
import { Link, useParams } from "@tanstack/react-router";

import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";

import { useBooksLibrary } from "./use-books-library.ts";

/** One for each author that a Book names, except on that author's own page. */
export function GoToAuthorItems({ names }: { readonly names: ReadonlyArray<string> }) {
  const { t } = useLingui();
  const { authorId: here } = useParams({ strict: false });
  const authors = useBooksLibrary((library) => library.authorsOf(names)) ?? [];
  return authors
    .filter(({ id }) => id !== here)
    .map(({ id, title }) => (
      <DropdownMenuItem
        key={id}
        render={<Link to="/library/authors/$authorId" params={{ authorId: id }} />}
      >
        {authors.length === 1 ? t`Go to author` : t`Go to ${title}`}
      </DropdownMenuItem>
    ));
}
