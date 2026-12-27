import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type AlbumWithTracks } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { Link, useParams } from "@tanstack/react-router";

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
              <Button size="lg" onClick={() => playFrom(0)}>
                <Icon name="playFill" />
                <Trans>Play</Trans>
              </Button>
            )}
            <FavouriteButton kind="album" id={album.id} title={album.title} />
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
