import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type AlbumWithTracks, currentTrack, type Track } from "@soundfold/core";
import { clockText, lengthText, spokenClock, spokenLength } from "@soundfold/text";
import { useLocalSearchParams } from "expo-router";
import { Pressable, View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { usePageCover } from "../cover-light/page-cover.ts";
import { PlayIcon } from "../playback/player-icons.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { Screen } from "../shell/screen.tsx";
import { useCommand } from "../use-command.ts";
import { LibraryCover } from "./library-cover.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

export function AlbumScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const shown = useMusicLibrary((library) => library.album(id));
  const status = useMusicLibrary(({ state }) => state.getState().status);
  if (shown) return <ShownAlbum {...shown} />;
  if (status !== "whole") {
    return (
      <Screen heading={t`Album`}>
        <LoadingLine />
      </Screen>
    );
  }
  return (
    <Screen heading={t`Album`} intro={t`This album isn't in your library.`}>
      <View className="mt-section">
        <ButtonLink href="/library" text={t`Go to Library`} look="primary" />
      </View>
    </Screen>
  );
}

function ShownAlbum({ album, tracks, discs, durationSeconds }: AlbumWithTracks) {
  const { t } = useLingui();
  usePageCover(album.coverId);
  const run = useCommand();
  const core = useCore();
  const playFrom = (index: number) => {
    if (core) void run(core.commands.player.playAlbum(tracks, index));
  };
  const factsWith = (length: string) => [
    ...(album.year === undefined ? [] : [String(album.year)]),
    // None have arrived yet when there are none.
    ...(tracks.length > 0
      ? [plural(tracks.length, { one: "# Track", other: "# Tracks" }), length]
      : []),
  ];
  return (
    <Screen
      heading={album.title}
      {...(album.artist ? { intro: album.artist } : {})}
      above={
        <View className="mb-8 w-72 max-w-full">
          <LibraryCover coverId={album.coverId} />
        </View>
      }
    >
      <Text
        accessibilityLabel={factsWith(spokenLength(durationSeconds)).join(", ")}
        className="mt-2 text-body text-muted-foreground"
      >
        {factsWith(lengthText(durationSeconds)).join(" · ")}
      </Text>
      {tracks.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Play`}
          className="mt-6 min-h-12 flex-row items-center gap-3 self-start rounded-full bg-primary px-6 py-2 active:opacity-80"
          onPress={() => playFrom(0)}
        >
          <PlayIcon />
          <Text className="text-lg text-primary-foreground">{t`Play`}</Text>
        </Pressable>
      )}
      <View className="mt-section">
        <LoadingLine />
        {discs.map(({ number: disc, tracks: onDisc }) => (
          <View key={disc} className="mb-8">
            {discs.length > 1 && (
              <Text accessibilityRole="header" className="mb-2 text-title text-foreground">
                {t`Disc ${disc}`}
              </Text>
            )}
            {onDisc.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                albumArtist={album.artist}
                onPlay={() => playFrom(tracks.indexOf(track))}
              />
            ))}
          </View>
        ))}
      </View>
    </Screen>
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
  const isCurrent = useListening((listening) => currentTrack(listening)?.id === track.id);
  const { title, trackNumber, durationSeconds } = track;
  const artist = track.artist === albumArtist ? "" : track.artist;
  const spoken = [trackNumber, title, artist, spokenClock(durationSeconds)].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken.join(", ")}
      accessibilityState={{ selected: isCurrent }}
      className="min-h-14 flex-row items-baseline gap-4 border-b border-border py-3 active:bg-secondary"
      onPress={onPlay}
    >
      <View className="min-w-6 items-end">
        <Text className="text-body text-muted-foreground tabular-nums">{trackNumber}</Text>
      </View>
      <View className="shrink grow">
        <Text className={`text-body text-foreground ${isCurrent ? "font-bold" : ""}`}>{title}</Text>
        {artist !== "" && <Text className="text-caption text-muted-foreground">{artist}</Text>}
      </View>
      <Text className="text-body text-muted-foreground tabular-nums">
        {clockText(durationSeconds)}
      </Text>
    </Pressable>
  );
}
