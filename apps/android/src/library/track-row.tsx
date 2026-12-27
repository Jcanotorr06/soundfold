import type { Track } from "@soundfold/core";
import { currentTrack } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import { Pressable, View } from "react-native";
import { Text } from "../components/text.tsx";
import { useListening } from "../playback/use-player.ts";
import { FavouriteButton } from "./favourite-button.tsx";

export function TrackRow({
  track,
  albumArtist,
  showNumber = true,
  onPlay,
}: {
  readonly track: Track;
  readonly albumArtist?: string;
  readonly showNumber?: boolean;
  readonly onPlay: () => void;
}) {
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === track.id);
  const { id, title, durationSeconds } = track;
  const trackNumber = showNumber ? track.trackNumber : undefined;
  const artist = track.artist === albumArtist ? "" : track.artist;
  const spoken = [trackNumber, title, artist, spokenClock(durationSeconds)].filter(Boolean);
  return (
    <View className="flex-row items-center border-b border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken.join(", ")}
        accessibilityState={{ selected: isCurrent }}
        className="min-h-14 min-w-0 flex-1 flex-row items-baseline gap-4 py-3 active:bg-secondary"
        onPress={onPlay}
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
          {artist !== "" && <Text className="text-caption text-muted-foreground">{artist}</Text>}
        </View>
        <Text className="text-body text-muted-foreground tabular-nums">
          {clockText(durationSeconds)}
        </Text>
      </Pressable>
      <FavouriteButton kind="track" id={id} title={title} />
    </View>
  );
}
