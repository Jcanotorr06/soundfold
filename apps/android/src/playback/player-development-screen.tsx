import {
  defaultSkips,
  type RunningBooksLibrary,
  type RunningCore,
  type RunningMusicLibrary,
  type RunningShowsLibrary,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { Pressable, ScrollView } from "react-native";

import { Text } from "../components/text.tsx";
import { useRunningLibrary } from "../library/use-library.ts";
import { useBooksLibrary } from "../library/use-books-library.ts";
import { useMusicLibrary } from "../library/use-music-library.ts";
import { useShowsLibrary } from "../library/use-shows-library.ts";
import { useCommand } from "../use-command.ts";
import { loadAlbum, loadSpoken, type SpokenRequest } from "./player-development.ts";
import { useCore } from "./use-player.ts";

// Plays an album of the connected Navidrome at soundfold://player-development?album=<title>&run=<number>,
// or a Book or an Episode of the connected Audiobookshelf with "title". Without either, "seek" and "speed"
// change what plays.
// docs/measuring.md#android-player has the other parameters. tools/measure-android-player.ts opens it, and
// it isn't part of the app.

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

type Request = SpokenRequest & {
  readonly album?: string;
  readonly gain?: string;
  readonly index?: string;
  readonly at?: string;
  readonly paused?: string;
  readonly seek?: string;
  /** Something new each time. Without it, nothing is loaded. */
  readonly run?: string;
};

const playAlbum = Effect.fnUntraced(function* (
  { commands }: RunningCore,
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
  yield* commands.player.prepare(items, start);
  if (paused === undefined) yield* commands.player.play;
});

const playSpoken = Effect.fnUntraced(function* (
  { commands }: RunningCore,
  libraries: { readonly books: RunningBooksLibrary; readonly shows: RunningShowsLibrary },
  request: Request,
) {
  const found = yield* loadSpoken(libraries, request);
  if (!found) return;
  const start = { index: 0, positionSeconds: Number(request.at ?? 0) };
  yield* commands.player.prepare([found.item], start, found.resolve);
  if (request.paused === undefined) yield* commands.player.play;
});

const change = Effect.fnUntraced(function* ({ commands }: RunningCore, { seek, speed }: Request) {
  if (speed !== undefined) yield* commands.player.setSpeed(Number(speed));
  if (seek !== undefined) yield* commands.player.seek(Number(seek));
});

export function PlayerDevelopmentScreen() {
  const core = useCore();
  return core && <Controls core={core} />;
}

function Controls({ core }: { readonly core: RunningCore }) {
  const run = useCommand();
  const music = useRunningLibrary("music");
  const books = useRunningLibrary("books");
  const shows = useRunningLibrary("shows");
  // After a start, albums are there before their Tracks.
  const hasMusic = useMusicLibrary((running) =>
    running.albums("name").some(({ id }) => running.album(id)?.tracks[0] !== undefined),
  );
  const hasBooks = useBooksLibrary((running) => running.books("name").length > 0);
  const hasShows = useShowsLibrary((running) => running.shows("name").length > 0);
  const params = useLocalSearchParams<Request>();
  const { subscribe, getState } = core.state;
  const player = useSyncExternalStore(subscribe, () => getState().player);
  const failure = useSyncExternalStore(subscribe, () => getState().playbackFailure?.reason);
  const { play, pause, skip, jump } = core.commands.player;

  const isReady =
    params.album !== undefined
      ? hasMusic
      : params.title !== undefined
        ? hasBooks && hasShows
        : params.run !== undefined;
  const load = useEffectEvent(() => {
    if (params.title !== undefined || params.book !== undefined) {
      if (books && shows) void run(playSpoken(core, { books, shows }, params));
    } else if (params.album === undefined) void run(change(core, params));
    else if (music) void run(playAlbum(core, music, params));
  });
  // The parameters are a new object each time, so this looks only at what a link always changes.
  useEffect(() => {
    if (isReady && params.run !== undefined) load();
  }, [isReady, params.run]);

  const lines = [
    player.item?.title,
    player.status,
    player.positionSeconds.toFixed(1),
    `${player.speed}×`,
    failure,
    player.seekingLimited ? names.limited : undefined,
  ];
  const { backSeconds, forwardSeconds } = player.item?.skips ?? defaultSkips;
  const actions = Object.entries({
    [names.previous]: skip(-1),
    [names.back]: jump(-backSeconds),
    [names.play]: play,
    [names.pause]: pause,
    [names.forward]: jump(forwardSeconds),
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
