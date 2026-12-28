import { LegendList } from "@legendapp/list/react-native";
import { type RunningMusicLibrary, Track } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, ScrollView, View } from "react-native";

import { Text } from "../components/text.tsx";
import { appOpened, startedAt } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { AlbumLink } from "./album-grid.tsx";
import { useRunningLibrary } from "./use-library.ts";
import { useMusicLibrary } from "./use-music-library.ts";

// Measures the library copy on a real device, at soundfold://library-measurements in builds made with
// EXPO_PUBLIC_LIBRARY_MEASUREMENTS=1. It isn't part of the app. Add ?list= and one of the lists below
// to scroll through it while measuring frames.

let albumsAfter: number | undefined;
let readyAfter: number | undefined;
/** Notes when the stored albums, and then the whole stored copy, could first be used. */
export const watchLibrary = async () => {
  const { state, albums } = (await appOpened).libraries.music;
  const note = () => {
    if (albums("name").length > 0) albumsAfter ??= performance.now() - startedAt;
    if (state.getState().status !== "opening") readyAfter ??= performance.now() - startedAt;
  };
  note();
  state.subscribe(note);
};

const Tracks = Schema.fromJsonString(Schema.Array(Track));
const plain = (text: string) =>
  text
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- The name of a Unicode form.
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/gu, "")
    .toLowerCase();

function timed<A>(work: () => A) {
  const start = performance.now();
  const result = work();
  return [Math.round(performance.now() - start), result] as const;
}
/** The middle one of five, because the first is often slower. */
function usually(work: () => unknown) {
  const times = Array.from({ length: 5 }, () => timed(work)[0]);
  return times.sort((one, other) => one - other)[2];
}

/** What a view waits for when it first opens. After that, its order is kept. */
const measureViews = (library: RunningMusicLibrary) => ({
  tracksByNameMs: timed(() => library.tracks("name"))[0],
  tracksByAddedMs: timed(() => library.tracks("recently-added"))[0],
  artistsMs: timed(() => library.artists("name"))[0],
  genresMs: timed(() => library.genres("name"))[0],
});

function measure(tracks: ReadonlyArray<Track>) {
  const records = Array.from({ length: Math.ceil(tracks.length / 500) }, (_, index) =>
    JSON.stringify(tracks.slice(index * 500, (index + 1) * 500)),
  );
  const [prepare, texts] = timed(() =>
    tracks.map(({ title, artist }) => plain(`${title}\n${artist}`)),
  );
  const search = (words: string) => usually(() => texts.filter((text) => text.includes(words)));
  return {
    tracks: tracks.length,
    albumsReadyMs: Math.round(albumsAfter ?? -1),
    libraryReadyMs: Math.round(readyAfter ?? -1),
    parseMs: usually(() => records.map((record) => JSON.parse(record) as unknown)),
    parseAndCheckMs: usually(() => records.map((record) => Schema.decodeSync(Tracks)(record))),
    prepareSearchMs: prepare,
    searchCommonMs: search("track"),
    searchAbsentMs: search("zzzz"),
  };
}

const names = { measure: "measure" };

export function LibraryMeasurementsScreen() {
  const { list } = useLocalSearchParams<{ list?: string }>();
  const run = useCommand();
  const library = useRunningLibrary("music");
  const albums = useMusicLibrary((running) => running.albums("name")) ?? [];
  const [results, setResults] = useState("");
  const allTracks = () => albums.flatMap(({ id }) => library?.album(id)?.tracks ?? []);
  if (list?.endsWith("tracks")) return <TrackList list={list} tracks={allTracks()} />;
  if (list === "flat-albums") {
    return (
      <FlatList
        data={albums}
        numColumns={2}
        columnWrapperStyle={{ gap: 16 }}
        contentContainerStyle={{ paddingHorizontal: 24, gap: 32 }}
        renderItem={({ item }) => (
          <View className="flex-1">
            <AlbumLink album={item} />
          </View>
        )}
      />
    );
  }
  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-6 p-gutter pt-safe">
      <Pressable
        accessibilityRole="button"
        className="min-h-12 justify-center rounded-full bg-primary px-6"
        onPress={() => {
          const measured = JSON.stringify(
            { ...(library && measureViews(library)), ...measure(allTracks()) },
            undefined,
            2,
          );
          setResults(measured);
          void run(Effect.logInfo(`library-measurements ${measured}`));
        }}
      >
        <Text className="text-body text-primary-foreground">{names.measure}</Text>
      </Pressable>
      <Text className="text-body text-foreground">{results}</Text>
    </ScrollView>
  );
}

const row = ({ item: { title, artist } }: { readonly item: Track }) => (
  <View className="min-h-14 justify-center px-gutter py-2">
    <Text className="text-body text-foreground">{title}</Text>
    <Text className="text-caption text-muted-foreground">{artist}</Text>
  </View>
);

function TrackList({
  list,
  tracks,
}: {
  readonly list: string;
  readonly tracks: ReadonlyArray<Track>;
}) {
  const [data] = useState(tracks);
  return list === "flat-tracks" ? (
    <FlatList data={data} renderItem={row} />
  ) : (
    <LegendList data={data} renderItem={row} recycleItems estimatedItemSize={56} />
  );
}
