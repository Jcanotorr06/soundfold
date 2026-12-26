import type { RunningMusicLibrary } from "@soundfold/core";
import * as Effect from "effect/Effect";
import { useLocalSearchParams } from "expo-router";
import { useContext, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView } from "react-native";

import { Text } from "../components/text.tsx";
import { MusicLibraryContext, useMusicLibrary } from "../library/use-music-library.ts";
import { appOpened } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { androidCapabilities } from "./android-player.ts";
import { loadAlbum, type PlayerDevelopment } from "./player-development.ts";

// Plays an album of the connected Navidrome at soundfold://player-development?album=<title>&run=<number>. A "|"
// between titles puts several in one list. Add &gain=track for each Track's own gain, &index= and &at= for another start, and &paused=1 to only load
// it. tools/measure-android-player.ts opens it, and it isn't part of the app.

const names = {
  previous: "previous",
  back: "back",
  play: "play",
  pause: "pause",
  forward: "forward",
  next: "next",
  track: "track",
  limited: "limited",
};

type Request = {
  readonly album?: string;
  readonly gain?: string;
  readonly index?: string;
  readonly at?: string;
  readonly paused?: string;
  /** Something new each time. Without it, nothing is loaded. */
  readonly run?: string;
};

const playAlbum = Effect.fnUntraced(function* (
  { commands }: PlayerDevelopment["core"],
  library: RunningMusicLibrary,
  { album, gain, index, at, paused }: Request,
) {
  const titles = album?.split("|") ?? [];
  const albums = yield* Effect.forEach(titles, (title) =>
    loadAlbum(library, title, gain !== names.track),
  );
  const items = albums.flatMap((tracks) => tracks ?? []);
  if (items.length === 0) return;
  const start = { index: Number(index ?? 0), positionSeconds: Number(at ?? 0) };
  yield* commands.player.prepare(items, start, androidCapabilities);
  if (paused === undefined) yield* commands.player.play;
});

export function PlayerDevelopmentScreen() {
  const [demo, setDemo] = useState<PlayerDevelopment>();
  useEffect(() => void appOpened.then((running) => setDemo(running.playerDevelopment)), []);
  return demo && <Controls demo={demo} />;
}

function Controls({ demo: { core } }: { readonly demo: PlayerDevelopment }) {
  const run = useCommand();
  const library = useContext(MusicLibraryContext);
  const isReady = useMusicLibrary((running) => running.albums("name").length > 0);
  const params = useLocalSearchParams<Request>();
  const { subscribe, getState } = core.state;
  const player = useSyncExternalStore(subscribe, () => getState().player);
  const failure = useSyncExternalStore(subscribe, () => getState().playbackFailure?.reason);
  const { play, pause, skip, jump } = core.commands.player;

  const load = useEffectEvent(() => {
    if (library) void run(playAlbum(core, library, params));
  });
  // The parameters are a new object each time, so this looks only at what a link always changes.
  useEffect(() => {
    if (isReady && params.run !== undefined) load();
  }, [isReady, params.run]);

  const lines = [
    player.item?.title,
    player.status,
    player.positionSeconds.toFixed(1),
    failure,
    player.seekingLimited ? names.limited : undefined,
  ];
  const actions = Object.entries({
    [names.previous]: skip(-1),
    [names.back]: jump(-10),
    [names.play]: play,
    [names.pause]: pause,
    [names.forward]: jump(10),
    [names.next]: skip(1),
  });
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 px-gutter pt-safe-offset-16 pb-safe-offset-16"
    >
      {lines.map((line, place) => (
        // oxlint-disable-next-line react/no-array-index-key -- Each line keeps its place.
        <Text key={place} className="text-xl text-foreground">
          {line}
        </Text>
      ))}
      {actions.map(([name, command]) => (
        <Pressable
          key={name}
          accessibilityRole="button"
          accessibilityLabel={name}
          className="min-h-12 justify-center rounded-lg bg-card px-4 py-2"
          onPress={() => void run(command)}
        >
          <Text className="text-lg text-foreground">{name}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
