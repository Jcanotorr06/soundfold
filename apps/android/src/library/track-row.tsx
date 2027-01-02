import type { Track } from "@soundfold/core";
import { currentTrack } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import { Pressable, View } from "react-native";
import { WithMenu } from "../components/menu.tsx";
import { Name, Text } from "../components/text.tsx";
import { DownloadMark } from "../downloads/download-mark.tsx";
import { useDownloadMenu, useDownloadWords } from "../downloads/use-downloads.ts";
import { useListening } from "../playback/use-player.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToAlbum, useGoToArtist } from "./use-go-to.ts";

/** What the menu of a Track holds, once it opens. */
export function useTrackMenu() {
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const goToAlbum = useGoToAlbum();
  const goToArtist = useGoToArtist();
  const download = useDownloadMenu();
  return (track: Track, isOnAlbum = false) => [
    ...addToQueue(() => [track]),
    ...addToPlaylist(() => [track]),
    ...(isOnAlbum ? [] : [goToAlbum(track.albumId)]),
    ...goToArtist(track.artistIds),
    ...download({ kind: "track", id: track.id }, () => [track]),
  ];
}

export function TrackRow({
  track,
  albumArtist,
  showNumber = true,
  onPlay,
}: {
  readonly track: Track;
  /** Missing where the Track isn't on its album's page. */
  readonly albumArtist?: string;
  readonly showNumber?: boolean;
  readonly onPlay: () => void;
}) {
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === track.id);
  const menu = useTrackMenu();
  const { id, title, durationSeconds } = track;
  const trackNumber = showNumber ? track.trackNumber : undefined;
  const artist = track.artist === albumArtist ? "" : track.artist;
  const download = useDownloadWords({ kind: "track", id });
  const spoken = [trackNumber, title, artist, spokenClock(durationSeconds), download].filter(
    Boolean,
  );
  return (
    <WithMenu
      name={title}
      items={() => menu(track, albumArtist !== undefined)}
      className="flex-row items-center border-b border-border"
    >
      {(openMenu) => (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spoken.join(", ")}
            accessibilityState={{ selected: isCurrent }}
            className="min-h-14 min-w-0 flex-1 flex-row items-baseline gap-4 py-3 active:bg-secondary"
            onPress={onPlay}
            onLongPress={openMenu}
          >
            {showNumber && (
              <View className="min-w-6 items-end">
                <Text className="text-body text-muted-foreground tabular-nums">{trackNumber}</Text>
              </View>
            )}
            <View className="shrink grow">
              <Name className={`text-body text-foreground ${isCurrent ? "font-bold" : ""}`}>
                {title}
              </Name>
              {artist !== "" && (
                <Name className="text-caption text-muted-foreground">{artist}</Name>
              )}
            </View>
            <DownloadMark item={{ kind: "track", id }} />
            <Text className="text-body text-muted-foreground tabular-nums">
              {clockText(durationSeconds)}
            </Text>
          </Pressable>
          <FavouriteButton kind="track" id={id} title={title} />
        </>
      )}
    </WithMenu>
  );
}
