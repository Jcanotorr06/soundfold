import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow, JustAddedItem, PickUpItem, PlaylistWithTracks } from "@soundfold/core";
import { kindText, namesText, resumeText } from "@soundfold/text";
import { Pressable, View } from "react-native";

import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Name, Text } from "../components/text.tsx";
import { CoverDownloadMark } from "../downloads/download-mark.tsx";
import { type HeardItem, useDownloadWords } from "../downloads/use-downloads.ts";
import { AlbumTile } from "../library/album-grid.tsx";
import { BookLink, useBookMenu } from "../library/book-grid.tsx";
import { CoverCorner } from "../library/cover-grid.tsx";
import { CoverRow } from "../library/cover-row.tsx";
import { PlayEpisode } from "../library/episode-list.tsx";
import { EpisodeTile, useEpisodeMenu } from "../library/episode-tile.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { LoadingShare } from "../library/loading-line.tsx";
import { PlaylistTile } from "../library/playlist-grid.tsx";
import { useEpisodeDetails, useEpisodeLength, useTimeLeft } from "../library/use-episode-length.ts";
import type { LibraryKind } from "../library/use-library.ts";
import { KindLine } from "../playback/medium-mark.tsx";
import { usePlaceText } from "../playback/recent-queues.tsx";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { useHome } from "./use-home.ts";

const noPickUps: ReadonlyArray<PickUpItem> = [];
const noEpisodes: ReadonlyArray<EpisodeOfShow> = [];
const nothingAdded: ReadonlyArray<JustAddedItem> = [];
const noPlaylists: ReadonlyArray<PlaylistWithTracks> = [];

const idOf = ({ id }: { readonly id: string }) => id;

/** What Home shows below the lines. An empty section isn't there. */
export function HomeSections() {
  const { t } = useLingui();
  const pickUps = useHome((home) => home.pickUpAgain()) ?? noPickUps;
  const episodes = useHome((home) => home.newEpisodes()) ?? noEpisodes;
  const added = useHome((home) => home.justAdded()) ?? nothingAdded;
  const playlists = useHome((home) => home.playlists()) ?? noPlaylists;
  const share = useHome((home) => home.loadingShare());
  return (
    <>
      <View className="mt-8">
        <LoadingShare share={share} />
      </View>
      <CoverRow name={t`Pick up again`} items={pickUps} idOf={idOf} className="mt-8">
        {(item) => <PickUpTile item={item} />}
      </CoverRow>
      <CoverRow name={t`New Episodes`} items={episodes} idOf={idOf} className="mt-section">
        {(episode) => <NewEpisode episode={episode} />}
      </CoverRow>
      <CoverRow name={t`Just added`} items={added} idOf={idOf} className="mt-section">
        {(item) =>
          item.kind === "album" ? (
            <AlbumTile album={item.album} isMixed />
          ) : (
            <BookLink book={item.book} isMixed />
          )
        }
      </CoverRow>
      <CoverRow name={t`Playlists`} items={playlists} idOf={idOf} className="mt-section">
        {(playlist) => <PlaylistTile playlist={playlist} />}
      </CoverRow>
    </>
  );
}

function NewEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const { shown, spoken } = useEpisodeDetails(useNow())(episode);
  return (
    <>
      <EpisodeTile episode={episode} spoken={spoken}>
        <Text className="text-caption text-muted-foreground">{shown}</Text>
      </EpisodeTile>
      <CoverCorner>
        <PlayEpisode episode={episode} />
      </CoverCorner>
    </>
  );
}

function PickUpTile({ item }: { readonly item: PickUpItem }) {
  switch (item.kind) {
    case "queue":
      return <PickUpQueue {...item} />;
    case "book":
      return <PickUpBook {...item} />;
    case "episode":
      return <PickUpEpisode {...item} />;
  }
}

type PickUp<Kind extends PickUpItem["kind"]> = Extract<PickUpItem, { readonly kind: Kind }>;

function PickUpQueue(item: PickUp<"queue">) {
  const { track } = item.queue;
  const place = usePlaceText(item.queue);
  return (
    <PickUpButton
      item={item}
      heard={{ kind: "track", id: track.id }}
      title={track.title}
      coverId={track.coverId}
      by={track.artist}
      share={item.share}
      shown={place}
      spoken={place}
    />
  );
}

function PickUpBook(item: PickUp<"book">) {
  const { book, share, secondsLeft } = item;
  const menu = useBookMenu(book);
  return (
    <PickUpButton
      item={item}
      heard={{ kind: "book", id: book.id }}
      title={book.title}
      coverId={book.coverId}
      library="books"
      by={namesText(book.authors)}
      share={share}
      {...useTimeLeft()(secondsLeft)}
      menu={menu}
    />
  );
}

function PickUpEpisode(item: PickUp<"episode">) {
  const { episode } = item;
  const { title, show, heard } = episode;
  const menu = useEpisodeMenu();
  return (
    <PickUpButton
      item={item}
      heard={{ kind: "episode", id: episode.id }}
      title={title}
      coverId={show.coverId}
      library="shows"
      by={show.title}
      share={heard?.share ?? 0}
      {...useEpisodeLength()(episode)}
      menu={() => menu(episode)}
    />
  );
}

/** Tapping it resumes it, unlike in a library, where it opens its page. */
function PickUpButton({
  item,
  heard,
  title,
  coverId,
  library,
  by,
  share,
  shown,
  spoken,
  menu,
}: {
  readonly item: PickUpItem;
  /** What it goes on with. */
  readonly heard: HeardItem;
  readonly title: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  /** Who made it, or its Show. */
  readonly by: string;
  /** How much of it was heard, from 0 to 1. */
  readonly share: number;
  /** How far it is, in words, and what a screen reader says for them. */
  readonly shown: string;
  readonly spoken: string;
  readonly menu?: () => ReadonlyArray<MenuItem>;
}) {
  const run = useCommand();
  const core = useCore();
  const download = useDownloadWords(heard);
  const button = (openMenu?: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[resumeText(title), kindText(item.kind, by), spoken, download]
        .filter(Boolean)
        .join(", ")}
      className="active:opacity-80"
      onPress={() => {
        if (core) void run(core.commands.player.pickUp(item));
      }}
      onLongPress={openMenu}
    >
      <View>
        <LibraryCover coverId={coverId} library={library} />
        <CoverDownloadMark item={heard} />
      </View>
      <Name className={`mt-3 text-body text-foreground ${menu ? "pe-9" : ""}`}>{title}</Name>
      <KindLine kind={item.kind} more={by} share={share} belowCover />
      <Text className="text-caption text-muted-foreground">{shown}</Text>
    </Pressable>
  );
  if (!menu) return button();
  return (
    <WithMenu name={title} items={menu} className="relative" belowCover>
      {button}
    </WithMenu>
  );
}
