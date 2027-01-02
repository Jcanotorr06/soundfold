import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type AlbumWithTracks } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { DownloadButton, DownloadProgress } from "../downloads/download-button.tsx";
import { useDownloadMenu } from "../downloads/use-downloads.ts";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { NothingDownloaded, PageFilter } from "./downloaded-filter.tsx";
import { ItemScreen } from "./item-screen.tsx";
import { FavouriteButton } from "./favourite-button.tsx";
import { PlayButtons } from "./play-buttons.tsx";
import { TrackRow } from "./track-row.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useGoToArtist } from "./use-go-to.ts";
import { useShownLibrary } from "./use-library.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function AlbumScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const whole = useMusicLibrary((library) => library.album(id));
  const shown = useShownLibrary("music", (library) => library.album(id));
  if (whole) return <ShownAlbum whole={whole} shown={shown ?? { ...whole, ...nothing }} />;
  return <MissingScreen heading={t`Album`} intro={t`This album isn't in your library.`} />;
}

const nothing = { tracks: [], discs: [], durationSeconds: 0 };

function ShownAlbum({
  whole,
  shown: { album, tracks, discs, durationSeconds },
}: {
  readonly whole: AlbumWithTracks;
  /** Only its Downloaded Tracks while the filter is on. */
  readonly shown: AlbumWithTracks;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const goToArtist = useGoToArtist();
  const download = useDownloadMenu();
  const item = { kind: "album", id: album.id } as const;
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
              <PlayButtons
                onPlay={() => playFrom(0)}
                onShuffle={() => core && void run(core.commands.player.playShuffled(tracks))}
              />
            )}
            <DownloadButton item={item} tracks={whole.tracks} />
            <View className="flex-row">
              <FavouriteButton kind="album" id={album.id} title={album.title} />
              {tracks.length > 0 && (
                <WithMenu
                  name={album.title}
                  items={() => [
                    ...addToQueue(() => tracks),
                    ...addToPlaylist(() => tracks),
                    ...goToArtist(album.artistIds),
                    ...download(item, () => whole.tracks),
                  ]}
                  className=""
                />
              )}
            </View>
          </View>
          <DownloadProgress item={item} />
          <PageFilter />
        </>
      }
    >
      <LoadingLine />
      <NothingDownloaded of={tracks} />
      {discs.map(({ number: disc, tracks: onDisc }) => (
        <View key={disc} className="mb-8">
          {whole.discs.length > 1 && (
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
