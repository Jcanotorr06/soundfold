import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { startCore } from "./core.ts";
import { Player, type PlaybackItem } from "./player.ts";
import { makePretendPlayer } from "./pretend-player.ts";
import { makePretendServer } from "./pretend-server.ts";
import { makePretendSecureStorage } from "./pretend-storage.ts";
import { BooksAndShowsSource, MusicSource } from "./sources.ts";

export const startPretendCore = Effect.gen(function* () {
  const server = yield* makePretendServer;
  const music = server.music();
  const spoken = server.booksAndShows();
  const credentials = yield* makePretendSecureStorage;
  yield* music.signIn(
    "fixture://music",
    { kind: "api-key", key: Redacted.make("fixture-key") },
    (session) => credentials.write("music", session),
  );
  yield* spoken.signIn(
    "fixture://spoken",
    {
      kind: "password",
      username: "fixture",
      password: Redacted.make("fixture-password"),
    },
    (session) => credentials.write("books-and-shows", session),
  );
  const { player, advance } = yield* makePretendPlayer;
  const core = yield* startCore.pipe(
    Effect.provideService(Player, player),
    Effect.provideService(MusicSource, music),
    Effect.provideService(BooksAndShowsSource, spoken),
  );
  const tracks = (yield* Stream.runCollect(music.readLibrary)).flatMap((part) => part.tracks);
  const items: ReadonlyArray<PlaybackItem> = tracks.map(({ id, title, durationSeconds }) => ({
    id,
    title,
    durationSeconds,
    medium: "music",
    gainDb: 0,
    speed: 1,
  }));
  yield* core.commands.player.prepare(items, { index: 0, positionSeconds: 0 }, []);
  yield* Effect.forever(Effect.sleep("1 second").pipe(Effect.andThen(advance(1)))).pipe(
    Effect.forkScoped,
  );
  return { core, listLength: items.length };
});

export type PretendCore = Effect.Success<typeof startPretendCore>;
