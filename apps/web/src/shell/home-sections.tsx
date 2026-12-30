import { Trans, useLingui } from "@lingui/react/macro";
import type {
  EpisodeOfShow,
  JustAddedItem,
  Medium,
  PickUpItem,
  PlaylistWithTracks,
} from "@soundfold/core";
import { kindText, namesText, resumeText } from "@soundfold/text";
import type { ReactNode } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { AlbumTile } from "../library/album-grid.tsx";
import { BookMenuItems, BookTile } from "../library/book-grid.tsx";
import { tileClassName } from "../library/cover-grid.tsx";
import { CoverRow } from "../library/cover-row.tsx";
import { EpisodeDetails, PlayEpisode } from "../library/episode-list.tsx";
import { EpisodeMenuItems, EpisodeTile } from "../library/episode-tile.tsx";
import { TimeLeft } from "../library/how-far.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { LoadingShare } from "../library/loading-line.tsx";
import { PlaylistTile } from "../library/playlist-grid.tsx";
import type { LibraryKind } from "../library/use-library.ts";
import { MediumMark } from "../player/medium-mark.tsx";
import { useCore } from "../player/use-player.ts";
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
  const now = useNow();
  const pickUps = useHome((home) => home.pickUpAgain()) ?? noPickUps;
  const episodes = useHome((home) => home.newEpisodes()) ?? noEpisodes;
  const added = useHome((home) => home.justAdded()) ?? nothingAdded;
  const playlists = useHome((home) => home.playlists()) ?? noPlaylists;
  const share = useHome((home) => home.loadingShare());
  return (
    <>
      <div className="mt-8">
        <LoadingShare share={share} />
      </div>
      <CoverRow name={t`Pick up again`} items={pickUps} idOf={idOf} className="mt-8">
        {(item) => <PickUpTile item={item} />}
      </CoverRow>
      <CoverRow name={t`New Episodes`} items={episodes} idOf={idOf} className="mt-section">
        {(episode) => (
          <EpisodeTile episode={episode} button={<PlayEpisode episode={episode} />}>
            <span className="block text-caption text-muted-foreground">
              <EpisodeDetails episode={episode} now={now} />
            </span>
          </EpisodeTile>
        )}
      </CoverRow>
      <CoverRow name={t`Just added`} items={added} idOf={idOf} className="mt-section">
        {(item) =>
          item.kind === "album" ? (
            <AlbumTile
              album={item.album}
              caption={<Kind medium="music">{kindText("album", item.album.artist)}</Kind>}
            />
          ) : (
            <BookTile
              book={item.book}
              caption={
                <Kind medium="audiobook">{kindText("book", namesText(item.book.authors))}</Kind>
              }
            />
          )
        }
      </CoverRow>
      <CoverRow name={t`Playlists`} items={playlists} idOf={idOf} className="mt-section">
        {(playlist) => <PlaylistTile playlist={playlist} />}
      </CoverRow>
    </>
  );
}

function Kind({
  medium,
  share,
  children,
}: {
  readonly medium: Medium;
  readonly share?: number;
  readonly children: string;
}) {
  return (
    <>
      <MediumMark medium={medium} {...(share !== undefined && { share })} />
      {children}
    </>
  );
}

/** Tapping it resumes it, unlike in a library, where it opens its page. */
function PickUpTile({ item }: { readonly item: PickUpItem }) {
  switch (item.kind) {
    case "queue": {
      const { track, trackCount, place } = item.queue;
      const position = place.index + 1;
      return (
        <PickUpButton
          item={item}
          title={track.title}
          coverId={track.coverId}
          kind={
            <Kind medium="music" share={position / trackCount}>
              {kindText("queue", track.artist)}
            </Kind>
          }
        >
          <Trans>
            Track {position} of {trackCount}
          </Trans>
        </PickUpButton>
      );
    }
    case "book": {
      const { book, share, secondsLeft } = item;
      return (
        <PickUpButton
          item={item}
          title={book.title}
          coverId={book.coverId}
          library="books"
          menuItems={<BookMenuItems book={book} />}
          kind={
            <Kind medium="audiobook" share={share}>
              {kindText("book", namesText(book.authors))}
            </Kind>
          }
        >
          <TimeLeft seconds={secondsLeft} />
        </PickUpButton>
      );
    }
    case "episode": {
      const { episode } = item;
      return (
        <PickUpButton
          item={item}
          title={episode.title}
          coverId={episode.show.coverId}
          library="shows"
          menuItems={<EpisodeMenuItems episode={episode} />}
          kind={
            <Kind medium="podcast" share={episode.heard?.share ?? 0}>
              {kindText("episode", episode.show.title)}
            </Kind>
          }
        >
          {episode.heard && <TimeLeft seconds={episode.heard.secondsLeft} />}
        </PickUpButton>
      );
    }
  }
}

function PickUpButton({
  item,
  title,
  coverId,
  library,
  kind,
  menuItems,
  children,
}: {
  readonly item: PickUpItem;
  readonly title: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  readonly kind: ReactNode;
  readonly menuItems?: ReactNode;
  /** How far it is, in words. The shape of its Medium shows it too. */
  readonly children: ReactNode;
}) {
  const run = useCommand();
  const core = useCore();
  const textClassName = menuItems ? "block pe-8" : "block";
  const button = (
    <button
      type="button"
      className={`${tileClassName} w-full text-start`}
      onClick={() => {
        if (core) void run(core.commands.player.pickUp(item));
      }}
    >
      <LibraryCover coverId={coverId} library={library} />
      <span className={`mt-3 text-body ${textClassName}`}>
        <span aria-hidden>{title}</span>
        <span className="sr-only">{resumeText(title)}</span>
      </span>
      <span className={`text-caption text-muted-foreground ${textClassName}`}>{kind}</span>
      <span className="block text-caption text-muted-foreground">{children}</span>
    </button>
  );
  if (!menuItems) return button;
  return (
    <WithMenu
      name={title}
      className="relative"
      // Beside the text, as for a Book.
      buttonClassName="absolute -end-3 top-1 mt-[100%]"
      items={menuItems}
    >
      {button}
    </WithMenu>
  );
}
