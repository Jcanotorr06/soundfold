import { useLingui } from "@lingui/react/macro";
import type { Track } from "@soundfold/core";
import { currentTrack } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";
import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useListening } from "../playback/use-player.ts";
import { FavouriteButton } from "./favourite-button.tsx";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToArtist } from "./use-go-to-artist.ts";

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
  const { t } = useLingui();
  const router = useRouter();
  const addToQueue = useAddToQueue();
  const goToArtist = useGoToArtist();
  const { id, albumId, title, durationSeconds } = track;
  const trackNumber = showNumber ? track.trackNumber : undefined;
  const artist = track.artist === albumArtist ? "" : track.artist;
  const spoken = [trackNumber, title, artist, spokenClock(durationSeconds)].filter(Boolean);
  const goToAlbum = () =>
    router.push({ pathname: "/library/albums/[id]", params: { id: albumId } });
  return (
    <WithMenu
      name={title}
      items={() => [
        ...addToQueue(() => [track]),
        ...(albumArtist === undefined ? [{ name: t`Go to album`, onPress: goToAlbum }] : []),
        ...goToArtist(track.artistIds),
      ]}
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
              <Text className={`text-body text-foreground ${isCurrent ? "font-bold" : ""}`}>
                {title}
              </Text>
              {artist !== "" && (
                <Text className="text-caption text-muted-foreground">{artist}</Text>
              )}
            </View>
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
