import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { AlbumWithTracks, Track } from "@soundfold/core";
import { clockText, lengthText, spokenClock, spokenLength } from "@soundfold/text";
import { useIsFocused, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { CoverLight } from "../cover-light/cover-light.tsx";
import { Screen } from "../shell/screen.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useCover, useMusicLibrary } from "./use-music-library.ts";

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
  const address = useCover(album.coverId);
  // The other tabs stay open behind it, and the whole app shares its colors.
  const focused = useIsFocused();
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
      // Until something plays, whose cover then lights every screen.
      behind={
        <CoverLight
          cover={
            focused && address !== undefined && album.coverId !== undefined
              ? { id: album.coverId, address }
              : undefined
          }
          drifting={false}
        />
      }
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
              <TrackRow key={track.id} track={track} albumArtist={album.artist} />
            ))}
          </View>
        ))}
      </View>
    </Screen>
  );
}

function TrackRow({ track, albumArtist }: { readonly track: Track; readonly albumArtist: string }) {
  const { title, trackNumber, durationSeconds } = track;
  const artist = track.artist === albumArtist ? "" : track.artist;
  const spoken = [trackNumber, title, artist, spokenClock(durationSeconds)].filter(Boolean);
  return (
    <View
      accessible
      accessibilityLabel={spoken.join(", ")}
      className="min-h-14 flex-row items-baseline gap-4 border-b border-border py-3"
    >
      <View className="min-w-6 items-end">
        <Text className="text-body text-muted-foreground tabular-nums">{trackNumber}</Text>
      </View>
      <View className="shrink grow">
        <Text className="text-body text-foreground">{title}</Text>
        {artist !== "" && <Text className="text-caption text-muted-foreground">{artist}</Text>}
      </View>
      <Text className="text-body text-muted-foreground tabular-nums">
        {clockText(durationSeconds)}
      </Text>
    </View>
  );
}
