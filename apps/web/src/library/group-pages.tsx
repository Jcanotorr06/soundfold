import { Plural, useLingui } from "@lingui/react/macro";
import type { AlbumGroup } from "@soundfold/core";
import { useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { AlbumGrid } from "./album-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { ItemPage } from "./item-page.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingPage } from "./missing-page.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function ArtistPage() {
  const { t } = useLingui();
  const { artistId } = useParams({ from: "/library/artists/$artistId" });
  const artist = useMusicLibrary((library) => library.artist(artistId));
  if (!artist)
    return <MissingPage name={t`Artist`} intro={t`This artist isn't in your library.`} />;
  return (
    <GroupPage group={artist}>
      <div className="-ms-3 mt-6">
        <FavouriteButton kind="artist" id={artist.id} title={artist.title} />
      </div>
    </GroupPage>
  );
}

export function GenrePage() {
  const { t } = useLingui();
  const { genre: id } = useParams({ from: "/library/genres/$genre" });
  const genre = useMusicLibrary((library) => library.genre(id));
  if (!genre) return <MissingPage name={t`Genre`} intro={t`This genre isn't in your library.`} />;
  return <GroupPage group={genre} />;
}

function GroupPage({
  group: { title, coverId, pictureId, albums },
  children,
}: {
  readonly group: AlbumGroup;
  readonly children?: ReactNode;
}) {
  return (
    <ItemPage
      name={title}
      coverId={pictureId}
      // The cover of one of its albums says nothing about the others.
      colorless={coverId === undefined}
      wide
      about={
        <>
          <p className="mt-2 text-body text-muted-foreground">
            <Plural value={albums.length} one="# album" other="# albums" />
          </p>
          {children}
        </>
      }
    >
      <LoadingLine />
      <AlbumGrid albums={albums} />
    </ItemPage>
  );
}
