import { Plural } from "@lingui/react/macro";
import type { AlbumGroup } from "@soundfold/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { CoverGrid, tileClassName } from "./cover-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { LibraryCover } from "./library-cover.tsx";
import type { LibraryKind } from "./use-library.ts";

export function ArtistGrid({ artists }: { readonly artists: ReadonlyArray<AlbumGroup> }) {
  return (
    <CoverGrid items={artists}>
      {(artist) => (
        <>
          <Link
            to="/library/artists/$artistId"
            params={{ artistId: artist.id }}
            className={tileClassName}
          >
            <GroupTile group={artist} count={<AlbumCount group={artist} />} />
          </Link>
          <div className="absolute end-2 top-2 rounded-full bg-background">
            <FavouriteButton kind="artist" id={artist.id} title={artist.title} />
          </div>
        </>
      )}
    </CoverGrid>
  );
}

export function GenreGrid({ genres }: { readonly genres: ReadonlyArray<AlbumGroup> }) {
  return (
    <CoverGrid items={genres}>
      {(genre) => (
        <Link to="/library/genres/$genre" params={{ genre: genre.id }} className={tileClassName}>
          <GroupTile group={genre} count={<AlbumCount group={genre} />} />
        </Link>
      )}
    </CoverGrid>
  );
}

const AlbumCount = ({ group: { albums } }: { readonly group: AlbumGroup }) => (
  <Plural value={albums.length} one="# album" other="# albums" />
);

export function GroupTile({
  group: { title, pictureId },
  library,
  count,
}: {
  readonly group: { readonly title: string; readonly pictureId?: string };
  readonly library?: LibraryKind;
  /** How much is in it. */
  readonly count: ReactNode;
}) {
  return (
    <>
      <LibraryCover coverId={pictureId} library={library} />
      <span className="mt-3 block text-body">{title}</span>
      <span className="block text-caption text-muted-foreground">{count}</span>
    </>
  );
}
