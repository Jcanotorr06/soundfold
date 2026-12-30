import { useLingui } from "@lingui/react/macro";
import type {
  EpisodeOfShow,
  JustAddedItem,
  Medium,
  PickUpItem,
  PlaylistWithTracks,
  RecentQueue,
  UnfinishedBook,
} from "@soundfold/core";
import { kindText, lengthText, namesText, resumeText, spokenLength } from "@soundfold/text";
import { Pressable, View } from "react-native";

import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { AlbumTile } from "../library/album-grid.tsx";
import { BookLink, useBookMenu } from "../library/book-grid.tsx";
import { CoverCorner } from "../library/cover-grid.tsx";
import { CoverRow } from "../library/cover-row.tsx";
import { PlayEpisode } from "../library/episode-list.tsx";
import { EpisodeTile, useEpisodeMenu } from "../library/episode-tile.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { LoadingShare } from "../library/loading-line.tsx";
import { PlaylistTile } from "../library/playlist-grid.tsx";
import { useEpisodeDetails, useEpisodeLength } from "../library/use-episode-length.ts";
import type { LibraryKind } from "../library/use-library.ts";
import { KindLine } from "../playback/medium-mark.tsx";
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
      return <PickUpQueue queue={item.queue} />;
    case "book":
      return <PickUpBook {...item} />;
    case "episode":
      return <PickUpEpisode episode={item.episode} />;
  }
}

function PickUpQueue({ queue: { id, track, trackCount, place } }: { readonly queue: RecentQueue }) {
  const { t } = useLingui();
  const position = place.index + 1;
  const words = t`Track ${position} of ${trackCount}`;
  return (
    <PickUpButton
      item={{ kind: "queue", id }}
      title={track.title}
      coverId={track.coverId}
      medium="music"
      kind={kindText("queue", track.artist)}
      share={position / trackCount}
      shown={words}
      spoken={words}
    />
  );
}

function PickUpBook({ book, share, secondsLeft }: UnfinishedBook) {
  const { t } = useLingui();
  const menu = useBookMenu(book);
  const [length, spoken] = [lengthText(secondsLeft), spokenLength(secondsLeft)];
  return (
    <PickUpButton
      item={{ kind: "book", id: book.id }}
      title={book.title}
      coverId={book.coverId}
      library="books"
      medium="audiobook"
      kind={kindText("book", namesText(book.authors))}
      share={share}
      shown={t`${length} left`}
      spoken={t`${spoken} left`}
      menu={menu}
    />
  );
}

function PickUpEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const menu = useEpisodeMenu();
  const { id, title, show, heard } = episode;
  return (
    <PickUpButton
      item={{ kind: "episode", id }}
      title={title}
      coverId={show.coverId}
      library="shows"
      medium="podcast"
      kind={kindText("episode", show.title)}
      share={heard?.share ?? 0}
      {...useEpisodeLength()(episode)}
      menu={() => menu(episode)}
    />
  );
}

/** Tapping it resumes it, unlike in a library, where it opens its page. */
function PickUpButton({
  item,
  title,
  coverId,
  library,
  medium,
  kind,
  share,
  shown,
  spoken,
  menu,
}: {
  readonly item: Pick<PickUpItem, "kind" | "id">;
  readonly title: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  readonly medium: Medium;
  readonly kind: string;
  /** How much of it was heard, from 0 to 1. */
  readonly share: number;
  /** How far it is, in words, and what a screen reader says for them. */
  readonly shown: string;
  readonly spoken: string;
  readonly menu?: () => ReadonlyArray<MenuItem>;
}) {
  const run = useCommand();
  const core = useCore();
  const button = (openMenu?: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[resumeText(title), kind, spoken].join(", ")}
      className="active:opacity-80"
      onPress={() => {
        if (core) void run(core.commands.player.pickUp(item));
      }}
      onLongPress={openMenu}
    >
      <LibraryCover coverId={coverId} library={library} />
      <Text className="mt-3 pe-9 text-body text-foreground">{title}</Text>
      <KindLine medium={medium} share={share} text={kind} />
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
