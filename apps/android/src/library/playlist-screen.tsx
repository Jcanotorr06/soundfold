import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type PlaylistWithTracks, rowKeys } from "@soundfold/core";
import { lengthText, spokenLength } from "@soundfold/text";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { DownloadButton, DownloadProgress } from "../downloads/download-button.tsx";
import { useDownloadMenu, useDownloadProgress } from "../downloads/use-downloads.ts";
import { useCore } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";
import { PageFilter, useNothingDownloaded } from "./downloaded-filter.tsx";
import { ItemHeader } from "./item-header.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { MissingScreen } from "./missing-screen.tsx";
import { PlayButtons } from "./play-buttons.tsx";
import { TrackList } from "./track-list.tsx";
import { useAddToPlaylist } from "./use-add-to-playlist.ts";
import { useAddToQueue } from "./use-add-to-queue.ts";
import { useShownLibrary } from "./use-library.ts";
import { useMusicLibrary } from "./use-music-library.ts";

export function PlaylistScreen() {
  const { t } = useLingui();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlist = useMusicLibrary((library) => library.playlist(id));
  const shown = useShownLibrary("music", (library) => library.playlist(id));
  const isKnown = useMusicLibrary((library) => library.playlists("name") !== undefined);
  if (playlist) {
    const { tracks, durationSeconds } = shown ?? { tracks: [], durationSeconds: 0 };
    return <ShownPlaylist playlist={playlist} tracks={tracks} durationSeconds={durationSeconds} />;
  }
  return (
    <MissingScreen
      heading={t`Playlist`}
      intro={t`This playlist isn't in your library.`}
      isKnown={isKnown === true}
    />
  );
}

function ShownPlaylist({
  playlist: { id, title, owner, coverId, trackCount, tracks: allTracks },
  tracks,
  durationSeconds,
}: {
  /** All of it. Its Tracks that are shown, and how long those are, are given besides. */
  readonly playlist: PlaylistWithTracks;
} & Pick<PlaylistWithTracks, "tracks" | "durationSeconds">) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const addToQueue = useAddToQueue();
  const addToPlaylist = useAddToPlaylist();
  const download = useDownloadMenu();
  const nothingDownloaded = useNothingDownloaded();
  const item = { kind: "playlist", id } as const;
  // It can still be removed once the playlist is empty.
  const hasDownload = useDownloadProgress(item) !== undefined;
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  const playFrom = (index: number) =>
    core && void run(core.commands.player.playTracks(tracks, index));
  const factsWith = (length: string) => [
    plural(tracks.length, { one: "# Track", other: "# Tracks" }),
    length,
  ];
  return (
    <TrackList
      tracks={tracks}
      // The same Track can be in it more than once.
      keys={rowKeys(tracks)}
      onPlay={playFrom}
      header={
        <>
          <ItemHeader
            name={title}
            coverId={coverId}
            // It is made of the covers of several albums.
            colorless
            intro={owner === undefined ? undefined : t`By ${owner}`}
            about={
              <>
                {tracks.length > 0 && (
                  <Text
                    accessibilityLabel={factsWith(spokenLength(durationSeconds)).join(", ")}
                    className="mt-2 text-body text-muted-foreground"
                  >
                    {factsWith(lengthText(durationSeconds)).join(" · ")}
                  </Text>
                )}
                {(allTracks.length > 0 || hasDownload) && (
                  <View className="mt-6 flex-row flex-wrap items-center gap-2">
                    {tracks.length > 0 && (
                      <PlayButtons
                        onPlay={() => playFrom(0)}
                        onShuffle={() =>
                          core && void run(core.commands.player.playShuffled(tracks))
                        }
                      />
                    )}
                    <DownloadButton item={item} tracks={allTracks} />
                    {tracks.length > 0 && (
                      <WithMenu
                        name={title}
                        items={() => [
                          ...addToQueue(() => tracks),
                          ...addToPlaylist(() => tracks, id),
                          ...download(item, () => allTracks),
                        ]}
                        className=""
                      />
                    )}
                  </View>
                )}
                <DownloadProgress item={item} />
                <PageFilter />
              </>
            }
          />
          <View className="px-gutter">
            <LoadingLine />
            {tracks.length === 0 && isWhole && (
              <Text className="text-title text-muted-foreground">
                {allTracks.length > 0
                  ? nothingDownloaded
                  : trackCount === 0
                    ? t`There is nothing in this playlist yet.`
                    : t`None of its Tracks are in your library.`}
              </Text>
            )}
          </View>
        </>
      }
    />
  );
}
