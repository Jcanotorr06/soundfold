import { Trans, useLingui } from "@lingui/react/macro";
import { isPlaying, type Track } from "@soundfold/core";
import { basePalette } from "@soundfold/design";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button, buttonVariants } from "#components/ui/button.tsx";
import { MenuButton } from "#components/with-menu.tsx";

import { Colors } from "../cover-light/colors.tsx";
import { CoverGlow, Lit } from "../cover-light/cover-light.tsx";
import { Cover } from "../cover-light/cover.tsx";
import { AddToPlaylistItem } from "../library/add-to-playlist-items.tsx";
import { FavouriteButton } from "../library/favourite-button.tsx";
import { GoToArtistItems } from "../library/go-to-artist-items.tsx";
import { GoToAlbumItem } from "../library/track-menu-items.tsx";
import { useCoverSource } from "../library/use-music-library.ts";
import { useTheme } from "../settings/use-theme.ts";
import { NoticeStrip } from "../shell/notice-strip.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { QueueList } from "./queue-list.tsx";
import { useCurrentTrack, useListening } from "./use-player.ts";
import { Volume } from "./volume.tsx";

/** The full-screen player. It fills the window by itself, without the navigation and the bottom bar. */
export function PlayerPage() {
  const { t } = useLingui();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const track = useCurrentTrack();
  const playing = useListening(isPlaying) ?? false;
  const name = t`Player`;
  return (
    <Lit fillsWindow drifting={playing} className="min-h-dvh">
      {/* The glow goes past the edges of a narrow window. */}
      <main className="overflow-x-clip px-gutter py-4 wrap-anywhere">
        <title>{t`${name} · Soundfold`}</title>
        {/* Not the Track's title, because it has focus and a screen reader would read the next one. */}
        <h1 tabIndex={-1} className="sr-only">
          {name}
        </h1>
        <div className="flex justify-between">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Close the player`}
            onClick={() => {
              if (canGoBack) router.history.back();
              else void router.navigate({ to: "/" });
            }}
          >
            <Icon name="caretDown" />
          </Button>
          {track && (
            <MenuButton
              name={track.title}
              items={
                <>
                  <AddToPlaylistItem tracks={() => [track]} />
                  <GoToAlbumItem albumId={track.albumId} />
                  <GoToArtistItems artistIds={track.artistIds} />
                </>
              }
            />
          )}
        </div>
        <div className="mx-auto max-w-xl">{track ? <Playing track={track} /> : <NothingYet />}</div>
      </main>
    </Lit>
  );
}

function Playing({ track }: { readonly track: Track }) {
  const { t } = useLingui();
  const source = useCoverSource(track.coverId);
  const theme = useTheme();
  const [isQueueOpen, showQueue] = useState(false);
  return (
    // The glow reaches 16% past the cover, and text is only readable beside it.
    <div
      className={
        isQueueOpen
          ? "[--cover:min(18dvh,10rem)]"
          : "[--cover:min(42dvh,26rem,calc(100vw-2*var(--spacing-gutter)))]"
      }
    >
      <div className="relative my-[calc(var(--cover)*0.17)]">
        <div className="relative isolate mx-auto w-max">
          <CoverGlow />
          {source ? (
            <Cover
              source={source.address}
              name=""
              className="h-(--cover)"
              wideClassName="w-(--cover)"
            />
          ) : (
            <div className="size-(--cover) rounded-xs bg-secondary" />
          )}
        </div>
        <div className="absolute inset-x-0 -bottom-8">
          {/* A notice looks the same everywhere. */}
          <Colors colors={basePalette[theme]}>
            <NoticeStrip />
          </Colors>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-display text-balance">{track.title}</p>
        <FavouriteButton kind="track" id={track.id} title={track.title} />
      </div>
      <p className="mt-2 text-title text-muted-foreground">{track.artist}</p>
      <div className="mt-6">
        <ProgressLine />
      </div>
      <div className="mt-4">
        <PlayerControls />
      </div>
      <div className="mx-auto mt-6 flex max-w-72 items-center gap-2">
        <div className="grow">
          <Volume />
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t`Queue`}
          aria-expanded={isQueueOpen}
          onClick={() => showQueue(!isQueueOpen)}
        >
          <Icon name="queue" />
        </Button>
      </div>
      {isQueueOpen && (
        <div className="mt-4 h-[max(50dvh,20rem)] border-t">
          <QueueList />
        </div>
      )}
    </div>
  );
}

function NothingYet() {
  return (
    <>
      <NoticeStrip />
      <p className="mt-section text-title text-muted-foreground">
        <Trans>Nothing has been played yet.</Trans>
      </p>
      <p className="mt-6">
        <Link to="/library" className={buttonVariants()}>
          <Trans>Go to Library</Trans>
        </Link>
      </p>
    </>
  );
}
