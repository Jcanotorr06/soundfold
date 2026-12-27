import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { AlbumWithTracks, Track } from "@soundfold/core";
import { clockText, lengthText, spokenClock, spokenLength } from "@soundfold/text";
import { Link, useParams } from "@tanstack/react-router";

import { Button, buttonVariants } from "#components/ui/button.tsx";

import { usePageCover } from "../cover-light/page-cover.ts";
import { playIcon } from "../player/icons.tsx";
import { useCore, useCurrentTrack } from "../player/use-player.ts";
import { Page } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { LibraryCover } from "./library-cover.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useCover, useMusicLibrary } from "./use-music-library.ts";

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
  const address = useCover(album.coverId);
  usePageCover(album.coverId, address);
  const run = useCommand();
  const core = useCore();
  const playFrom = (index: number) => {
    if (core) void run(core.commands.player.playAlbum(tracks, index));
  };
  return (
    <Page
      name={album.title}
      above={
        <div className="mb-8 w-72 max-w-full">
          <LibraryCover coverId={album.coverId} />
        </div>
      }
      {...(album.artist ? { intro: album.artist } : {})}
    >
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
      {tracks.length > 0 && (
        <p className="mt-6">
          <Button size="lg" onClick={() => playFrom(0)}>
            {playIcon}
            <Trans>Play</Trans>
          </Button>
        </p>
      )}
      <div className="mt-section">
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
      </div>
    </Page>
  );
}

function TrackRow({
  track,
  albumArtist,
  onPlay,
}: {
  readonly track: Track;
  readonly albumArtist: string;
  readonly onPlay: () => void;
}) {
  const { id, title, artist, trackNumber, durationSeconds } = track;
  const isCurrent = useCurrentTrack()?.id === id;
  return (
    <li className="border-b last:border-0">
      <button
        type="button"
        aria-current={isCurrent}
        className="flex min-h-14 w-full items-baseline gap-4 rounded-sm py-3 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:font-bold"
        onClick={onPlay}
      >
        <span className="min-w-6 text-end text-muted-foreground tabular-nums">{trackNumber}</span>
        <span className="min-w-0 grow">
          <span className="block text-body">{title}</span>
          {artist !== albumArtist && (
            <span className="block text-caption text-muted-foreground">{artist}</span>
          )}
        </span>
        <span className="text-muted-foreground tabular-nums">
          <span aria-hidden>{clockText(durationSeconds)}</span>
          <span className="sr-only">{spokenClock(durationSeconds)}</span>
        </span>
      </button>
    </li>
  );
}
