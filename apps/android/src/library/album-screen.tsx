import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type AlbumWithTracks } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { useLocalSearchParams } from "expo-router";
import { Pressable, View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Icon } from "../components/icon.tsx";
import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useCore } from "../playback/use-player.ts";
import { Screen } from "../shell/screen.tsx";
import { useCommand } from "../use-command.ts";
import { ItemScreen } from "./item-screen.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { TrackRow } from "./track-row.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToArtist } from "./use-go-to-artist.ts";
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
  const run = useCommand();
  const core = useCore();
  const addToQueue = useAddToQueue();
  const goToArtist = useGoToArtist();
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
    <ItemScreen
      name={album.title}
      coverId={album.coverId}
      intro={album.artist || undefined}
      about={
        <>
          <Text
            accessibilityLabel={factsWith(spokenLength(durationSeconds)).join(", ")}
            className="mt-2 text-body text-muted-foreground"
          >
            {factsWith(lengthText(durationSeconds)).join(" · ")}
          </Text>
          <View className="mt-6 flex-row flex-wrap items-center gap-2">
            {tracks.length > 0 && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t`Play`}
                  className="min-h-12 flex-row items-center gap-3 rounded-full bg-primary px-5 py-2 active:opacity-80"
                  onPress={() => playFrom(0)}
                >
                  <Icon name="playFill" color="--primary-foreground" />
                  <Text className="text-lg text-primary-foreground">{t`Play`}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t`Shuffle`}
                  className="min-h-12 flex-row items-center gap-3 rounded-full bg-secondary px-5 py-2 active:opacity-80"
                  onPress={() => {
                    if (core) void run(core.commands.player.playShuffled(tracks));
                  }}
                >
                  <Icon name="shuffle" />
                  <Text className="text-lg text-foreground">{t`Shuffle`}</Text>
                </Pressable>
              </>
            )}
            <View className="flex-row">
              <FavouriteButton kind="album" id={album.id} title={album.title} />
              {tracks.length > 0 && (
                <WithMenu
                  name={album.title}
                  items={() => [...addToQueue(() => tracks), ...goToArtist(album.artistIds)]}
                  className=""
                />
              )}
            </View>
          </View>
        </>
      }
    >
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
    </ItemScreen>
  );
}
