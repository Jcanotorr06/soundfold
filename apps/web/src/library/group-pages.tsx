import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { AlbumGroup } from "@soundfold/core";
import { Link, useParams } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { buttonVariants } from "#components/ui/button.tsx";

import { Page } from "../shell/page.tsx";
import { AlbumGrid } from "./album-grid.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { ItemPage } from "./item-page.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function ArtistPage() {
  const { t } = useLingui();
  const { artistId } = useParams({ from: "/library/artists/$artistId" });
  const artist = useMusicLibrary((library) => library.artist(artistId));
  if (!artist) return <Missing name={t`Artist`} intro={t`This artist isn't in your library.`} />;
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
  if (!genre) return <Missing name={t`Genre`} intro={t`This genre isn't in your library.`} />;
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

/** It may still arrive, until the library is whole. */
export function Missing({
  name,
  intro,
  isKnown = true,
}: {
  readonly name: string;
  readonly intro: string;
  /** For what arrives beside the library: whether that is there. */
  readonly isKnown?: boolean;
}) {
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  if (!isWhole || !isKnown)
    return (
      <Page name={name}>
        <LoadingLine />
      </Page>
    );
  return (
    <Page name={name} intro={intro}>
      <p className="mt-section">
        <Link to="/library" className={buttonVariants()}>
          <Trans>Go to Library</Trans>
        </Link>
      </p>
    </Page>
  );
}
