import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type AlbumWithTracks } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { Link, useParams } from "@tanstack/react-router";

import { MenuButton } from "#components/with-menu.tsx";
import { Icon } from "#components/icon.tsx";
import { Button, buttonVariants } from "#components/ui/button.tsx";

import { useCore } from "../player/use-player.ts";
import { Page } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { ItemPage } from "./item-page.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { TrackRow } from "./track-row.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";
import { AddToPlaylistItem } from "./add-to-playlist-items.tsx";
import { AddToQueueItems } from "./add-to-queue-items.tsx";
import { GoToArtistItems } from "./go-to-artist-items.tsx";

export function AlbumPage() {
  const { t } = useLingui();
  const { albumId } = useParams({ from: "/library/albums/$albumId" });
  const shown = useMusicLibrary((library) => library.album(albumId));
  const status = useMusicLibrary(({ state }) => state.getState().status);
  if (shown) return <ShownAlbum {...shown} />;
  if (status !== "whole") {
    return (
      <Page name={t`Album`}>
        <LoadingLine />
      </Page>
    );
  }
  return (
    <Page name={t`Album`} intro={t`This album isn't in your library.`}>
      <p className="mt-section">
        <Link to="/library" className={buttonVariants()}>
          <Trans>Go to Library</Trans>
        </Link>
      </p>
    </Page>
  );
}

function ShownAlbum({ album, tracks, discs, durationSeconds }: AlbumWithTracks) {
  const run = useCommand();
  const core = useCore();
  const playFrom = (index: number) => {
    if (core) void run(core.commands.player.playAlbum(tracks, index));
  };
  const shuffle = () => {
    if (core) void run(core.commands.player.playShuffled(tracks));
  };
  return (
    <ItemPage
      name={album.title}
      coverId={album.coverId}
      intro={album.artist || undefined}
      about={
        <>
          <p className="mt-2 text-body text-muted-foreground">
            {album.year}
            {album.year !== undefined && tracks.length > 0 && " · "}
            {/* None have arrived yet when there are none. */}
            {tracks.length > 0 && (
              <>
                <Plural value={tracks.length} one="# Track" other="# Tracks" />
                <span aria-hidden>{` · ${lengthText(durationSeconds)}`}</span>
                <span className="sr-only">{`, ${spokenLength(durationSeconds)}`}</span>
              </>
            )}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            {tracks.length > 0 && (
              <>
                <Button size="lg" onClick={() => playFrom(0)}>
                  <Icon name="playFill" />
                  <Trans>Play</Trans>
                </Button>
                <Button size="lg" variant="secondary" onClick={shuffle}>
                  <Icon name="shuffle" />
                  <Trans>Shuffle</Trans>
                </Button>
              </>
            )}
            <div className="flex">
              <FavouriteButton kind="album" id={album.id} title={album.title} />
              {tracks.length > 0 && (
                <MenuButton
                  name={album.title}
                  items={
                    <>
                      <AddToQueueItems tracks={() => tracks} />
                      <AddToPlaylistItem tracks={() => tracks} />
                      <GoToArtistItems artistIds={album.artistIds} />
                    </>
                  }
                />
              )}
            </div>
          </div>
        </>
      }
    >
      <LoadingLine />
      {discs.map(({ number: disc, tracks: onDisc }) => (
        <section key={disc} className="mb-8">
          {discs.length > 1 && (
            <h2 className="mb-2 text-title">
              <Trans>Disc {disc}</Trans>
            </h2>
          )}
          <ol>
            {onDisc.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                albumArtist={album.artist}
                onPlay={() => playFrom(tracks.indexOf(track))}
              />
            ))}
          </ol>
        </section>
      ))}
    </ItemPage>
  );
}
