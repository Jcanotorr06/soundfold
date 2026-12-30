import {
  type EpisodeOfShow,
  fromItsAlbum,
  mediumOfKind,
  type SearchResult,
  type Track,
} from "@soundfold/core";
import { resultDetail } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { AddToUpNextButton } from "../library/add-to-up-next.tsx";
import { AlbumMenuItems } from "../library/album-grid.tsx";
import { BookMenuItems } from "../library/book-grid.tsx";
import { PlayEpisode } from "../library/episode-list.tsx";
import { EpisodeMenuItems } from "../library/episode-tile.tsx";
import { FavouriteButton } from "../library/favourite-button.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { PlaylistMenuItems } from "../library/playlist-grid.tsx";
import { rowClassName } from "../library/row-list.tsx";
import { TrackMenuItems } from "../library/track-menu-items.tsx";
import { libraryOf } from "../library/use-library.ts";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useShowsLibrary } from "../library/use-shows-library.ts";
import { KindLine } from "../player/medium-mark.tsx";
import { useCore } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";

/** One result. A Track plays, and anything else opens its page, with the buttons that it has elsewhere. */
export function ResultRow({ result }: { readonly result: SearchResult }) {
  const { kind, item } = result;
  const { id, title } = item;
  switch (kind) {
    case "artist":
      return (
        <Row>
          <Link to="/library/artists/$artistId" params={{ artistId: id }} className={rowClassName}>
            <About result={result} coverId={item.pictureId} />
          </Link>
          <FavouriteButton kind="artist" id={id} title={title} />
        </Row>
      );
    case "genre":
      return (
        <Row>
          <Link to="/library/genres/$genre" params={{ genre: id }} className={rowClassName}>
            <About result={result} coverId={item.pictureId} />
          </Link>
        </Row>
      );
    case "album":
      return (
        <Row menu={{ name: title, items: <AlbumMenuItems album={item} /> }}>
          <Link to="/library/albums/$albumId" params={{ albumId: id }} className={rowClassName}>
            <About result={result} coverId={item.coverId} />
          </Link>
          <FavouriteButton kind="album" id={id} title={title} />
        </Row>
      );
    case "track":
      return (
        <Row menu={{ name: title, items: <TrackMenuItems tracks={[item]} /> }}>
          <PlayTrack track={item}>
            <About result={result} coverId={item.coverId} />
          </PlayTrack>
          <FavouriteButton kind="track" id={id} title={title} />
        </Row>
      );
    case "playlist":
      return (
        <Row
          menu={
            item.tracks.length > 0
              ? { name: title, items: <PlaylistMenuItems playlist={item} /> }
              : undefined
          }
        >
          <Link
            to="/library/playlists/$playlistId"
            params={{ playlistId: id }}
            className={rowClassName}
          >
            <About result={result} coverId={item.coverId} />
          </Link>
        </Row>
      );
    case "book":
      return (
        <Row menu={{ name: title, items: <BookMenuItems book={item} /> }}>
          <Link to="/library/books/$bookId" params={{ bookId: id }} className={rowClassName}>
            <About result={result} coverId={item.coverId} />
          </Link>
        </Row>
      );
    case "author":
      return (
        <Row>
          <Link to="/library/authors/$authorId" params={{ authorId: id }} className={rowClassName}>
            <About result={result} coverId={item.pictureId} />
          </Link>
        </Row>
      );
    case "series":
      return (
        <Row>
          <Link to="/library/series/$seriesId" params={{ seriesId: id }} className={rowClassName}>
            <About result={result} coverId={item.pictureId} />
          </Link>
        </Row>
      );
    case "collection":
      return (
        <Row>
          <Link
            to="/library/collections/$collectionId"
            params={{ collectionId: id }}
            className={rowClassName}
          >
            <About result={result} coverId={item.pictureId} />
          </Link>
        </Row>
      );
    case "show":
      return (
        <Row>
          <Link to="/library/shows/$showId" params={{ showId: id }} className={rowClassName}>
            <About result={result} coverId={item.coverId} />
          </Link>
        </Row>
      );
    case "episode":
      return (
        <EpisodeRow found={item}>
          <About result={result} coverId={item.show.coverId} />
        </EpisodeRow>
      );
  }
}

/** What it opens or plays, and then its buttons. */
function Row({
  menu,
  children,
}: {
  readonly menu?: { readonly name: string; readonly items: ReactNode } | undefined;
  readonly children: ReactNode;
}) {
  const className = "flex items-center";
  if (!menu) return <div className={className}>{children}</div>;
  return (
    <WithMenu {...menu} className={className}>
      {children}
    </WithMenu>
  );
}

function About({
  result,
  coverId,
}: {
  readonly result: SearchResult;
  readonly coverId: string | undefined;
}) {
  const isMusicWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  return (
    <>
      <span className="w-12 shrink-0">
        <LibraryCover coverId={coverId} library={libraryOf[mediumOfKind[result.kind]]} />
      </span>
      <span className="min-w-0 grow">
        <span className="block text-body">{result.item.title}</span>
        <span className="block text-caption text-muted-foreground">
          <KindLine kind={result.kind} more={resultDetail(result, isMusicWhole ?? false)} />
        </span>
      </span>
    </>
  );
}

function PlayTrack({ track, children }: { readonly track: Track; readonly children: ReactNode }) {
  const run = useCommand();
  const core = useCore();
  const music = useMusicLibrary((library) => library);
  return (
    <button
      type="button"
      className={rowClassName}
      onClick={() => {
        if (core && music) void run(core.commands.player.playAlbum(...fromItsAlbum(music, track)));
      }}
    >
      {children}
    </button>
  );
}

function EpisodeRow({
  found,
  children,
}: {
  readonly found: EpisodeOfShow;
  readonly children: ReactNode;
}) {
  // It may have been heard since it was found.
  const episode = useShowsLibrary((library) => library.episode(found.id)) ?? found;
  const { id, title } = episode;
  return (
    <Row menu={{ name: title, items: <EpisodeMenuItems episode={episode} /> }}>
      <Link to="/library/episodes/$episodeId" params={{ episodeId: id }} className={rowClassName}>
        {children}
      </Link>
      <PlayEpisode episode={episode} />
      <AddToUpNextButton episode={episode} />
    </Row>
  );
}
