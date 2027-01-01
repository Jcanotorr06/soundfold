import type { Show } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { LibraryCover } from "./library-cover.tsx";

export function ShowGrid({ shows }: { readonly shows: ReadonlyArray<Show> }) {
  return (
    <CoverGrid items={shows}>
      {({ id, title, author, coverId }) => (
        <Link to="/library/shows/$showId" params={{ showId: id }} className={tileClassName}>
          <LibraryCover coverId={coverId} library="shows" />
          <span className="mt-3 block text-body">{title}</span>
          <span className="block text-caption text-muted-foreground">{author}</span>
        </Link>
      )}
    </CoverGrid>
  );
}
