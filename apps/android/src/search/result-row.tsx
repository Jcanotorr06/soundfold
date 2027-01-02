import { type EpisodeOfShow, fromItsAlbum, mediumOfKind, type SearchResult } from "@soundfold/core";
import { kindText, resultDetail } from "@soundfold/text";
import { type Href, useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Name } from "../components/text.tsx";
import { DownloadMark } from "../downloads/download-mark.tsx";
import { useDownloadWords } from "../downloads/use-downloads.ts";
import { AddToUpNextButton } from "../library/add-to-up-next.tsx";
import { useAlbumMenu } from "../library/album-grid.tsx";
import { useBookMenu } from "../library/book-grid.tsx";
import { PlayEpisode } from "../library/episode-list.tsx";
import { useEpisodeMenu } from "../library/episode-tile.tsx";
import { FavouriteButton } from "../library/favourite-button.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { usePlaylistMenu } from "../library/playlist-grid.tsx";
import { useTrackMenu } from "../library/track-row.tsx";
import { libraryOf } from "../library/use-library.ts";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useShowsLibrary } from "../library/use-shows-library.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";

type Result<Kind extends SearchResult["kind"]> = Extract<SearchResult, { readonly kind: Kind }>;

/** One result. A Track plays, and anything else opens its page, with the buttons that it has elsewhere. */
export function ResultRow({ result }: { readonly result: SearchResult }) {
  switch (result.kind) {
    case "artist":
      return (
        <Row
          result={result}
          coverId={result.item.pictureId}
          opens={{ pathname: "/library/artists/[id]", params: { id: result.item.id } }}
        >
          <FavouriteButton kind="artist" id={result.item.id} title={result.item.title} />
        </Row>
      );
    case "genre":
      return (
        <Row
          result={result}
          coverId={result.item.pictureId}
          opens={{ pathname: "/library/genres/[id]", params: { id: result.item.id } }}
        />
      );
    case "album":
      return <AlbumRow result={result} />;
    case "track":
      return <TrackRow result={result} />;
    case "playlist":
      return <PlaylistRow result={result} />;
    case "book":
      return <BookRow result={result} />;
    case "author":
      return (
        <Row
          result={result}
          coverId={result.item.pictureId}
          opens={{ pathname: "/library/authors/[id]", params: { id: result.item.id } }}
        />
      );
    case "series":
      return (
        <Row
          result={result}
          coverId={result.item.pictureId}
          opens={{ pathname: "/library/series/[id]", params: { id: result.item.id } }}
        />
      );
    case "collection":
      return (
        <Row
          result={result}
          coverId={result.item.pictureId}
          opens={{ pathname: "/library/collections/[id]", params: { id: result.item.id } }}
        />
      );
    case "show":
      return (
        <Row
          result={result}
          coverId={result.item.coverId}
          opens={{ pathname: "/library/shows/[id]", params: { id: result.item.id } }}
        />
      );
    case "episode":
      return <EpisodeRow result={result} />;
  }
}

function AlbumRow({ result }: { readonly result: Result<"album"> }) {
  const menu = useAlbumMenu();
  const { id, title, coverId } = result.item;
  return (
    <Row
      result={result}
      coverId={coverId}
      opens={{ pathname: "/library/albums/[id]", params: { id } }}
      menu={() => menu(result.item)}
    >
      <FavouriteButton kind="album" id={id} title={title} />
    </Row>
  );
}

function TrackRow({ result }: { readonly result: Result<"track"> }) {
  const run = useCommand();
  const core = useCore();
  const music = useMusicLibrary((library) => library);
  const menu = useTrackMenu();
  const { id, title, coverId } = result.item;
  const download = useDownloadWords({ kind: "track", id });
  return (
    <Row
      result={result}
      coverId={coverId}
      spokenState={download}
      plays={() => {
        if (core && music)
          void run(core.commands.player.playAlbum(...fromItsAlbum(music, result.item)));
      }}
      menu={() => menu(result.item)}
    >
      <DownloadMark item={{ kind: "track", id }} />
      <FavouriteButton kind="track" id={id} title={title} />
    </Row>
  );
}

function PlaylistRow({ result }: { readonly result: Result<"playlist"> }) {
  const menu = usePlaylistMenu();
  const { id, coverId, tracks } = result.item;
  return (
    <Row
      result={result}
      coverId={coverId}
      opens={{ pathname: "/library/playlists/[id]", params: { id } }}
      menu={tracks.length > 0 ? () => menu(result.item) : undefined}
    />
  );
}

function BookRow({ result }: { readonly result: Result<"book"> }) {
  const menu = useBookMenu(result.item);
  const { id, coverId } = result.item;
  const download = useDownloadWords({ kind: "book", id });
  return (
    <Row
      result={result}
      coverId={coverId}
      opens={{ pathname: "/library/books/[id]", params: { id } }}
      spokenState={download}
      menu={menu}
    >
      <DownloadMark item={{ kind: "book", id }} />
    </Row>
  );
}

function EpisodeRow({ result }: { readonly result: Result<"episode"> }) {
  const menu = useEpisodeMenu();
  const found: EpisodeOfShow = result.item;
  // It may have been heard since it was found.
  const episode = useShowsLibrary((library) => library.episode(found.id)) ?? found;
  const item = { kind: "episode", id: found.id } as const;
  const download = useDownloadWords(item);
  return (
    <Row
      result={result}
      coverId={episode.show.coverId}
      opens={{ pathname: "/library/episodes/[id]", params: { id: episode.id } }}
      spokenState={download}
      menu={() => menu(episode)}
    >
      <DownloadMark item={item} />
      <PlayEpisode episode={episode} />
      <AddToUpNextButton episode={episode} />
    </Row>
  );
}

function Row({
  result,
  coverId,
  menu,
  spokenState,
  children,
  ...tap
}: {
  readonly result: SearchResult;
  readonly coverId: string | undefined;
  readonly menu?: (() => ReadonlyArray<MenuItem>) | undefined;
  /** What else a screen reader says of it. */
  readonly spokenState?: string | undefined;
  /** Its other buttons. */
  readonly children?: ReactNode;
} & ({ readonly opens: Href } | { readonly plays: () => void })) {
  const router = useRouter();
  const { kind, item } = result;
  const isMusicWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  const detail = resultDetail(result, isMusicWhole ?? false);
  const row = (openMenu?: () => void) => (
    <>
      <Pressable
        accessibilityRole={"opens" in tap ? "link" : "button"}
        accessibilityLabel={[item.title, kindText(kind, detail), spokenState]
          .filter(Boolean)
          .join(", ")}
        className="min-h-14 min-w-0 flex-1 flex-row items-center gap-4 py-3 active:bg-secondary"
        onPress={() => ("opens" in tap ? router.push(tap.opens) : tap.plays())}
        onLongPress={openMenu}
      >
        <View className="w-12">
          <LibraryCover coverId={coverId} library={libraryOf[mediumOfKind[kind]]} />
        </View>
        <View className="shrink grow">
          <Name className="text-body text-foreground">{item.title}</Name>
          <KindLine kind={kind} more={detail} />
        </View>
      </Pressable>
      {children}
    </>
  );
  const className = "grow flex-row items-center border-b border-border";
  if (!menu) return <View className={className}>{row()}</View>;
  return (
    <WithMenu name={item.title} items={menu} className={className}>
      {row}
    </WithMenu>
  );
}
