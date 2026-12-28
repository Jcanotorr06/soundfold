import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { startListening } from "./listening.ts";
import { logOperation } from "./observability.ts";
import { Player, PlayerFailure, type RemoteCommand } from "./player.ts";
import {
  BooksAndShowsSource,
  MusicSource,
  type Progress,
  type QueuePlace,
  type SourceFailure,
  type SpokenItem,
} from "./sources.ts";
import type { SourceKind } from "./storage.ts";

export class SourceMissing extends Data.TaggedError("SourceMissing")<{
  readonly source: SourceKind;
}> {}

function withSource<S, A>(
  source: Option.Option<S>,
  kind: SourceKind,
  use: (source: S) => Effect.Effect<A, SourceMissing | SourceFailure>,
): Effect.Effect<A, SourceMissing | SourceFailure> {
  return Option.isSome(source)
    ? use(source.value)
    : Effect.fail(new SourceMissing({ source: kind }));
}

const missingMusic = Effect.fail(new SourceMissing({ source: "music" }));

function mediaFailure(failure: SourceMissing | SourceFailure) {
  if (failure instanceof SourceMissing) return new PlayerFailure({ reason: "unavailable" });
  switch (failure.reason) {
    case "offline":
    case "unreachable":
    case "untrusted-certificate":
    case "server-error":
      return new PlayerFailure({ reason: "connection" });
    case "sign-in-required":
      return new PlayerFailure({ reason: "sign-in-required" });
    case "missing":
      return new PlayerFailure({ reason: "media-missing" });
    case "invalid-address":
    case "http-confirmation-required":
    case "unsupported-version":
    case "refused":
    case "invalid-reply":
    case "credential-storage":
      return new PlayerFailure({ reason: "unavailable" });
  }
}

const playerAction = <Value>(name: string, action: Effect.Effect<Value, PlayerFailure>) =>
  logOperation(`command.player.${name}`, action);

/**
 * Start once in the app's scope. Either Source may be absent at startup. Closing the scope pauses what is
 * playing, as when another browser tab takes over.
 */
export const startCore = Effect.gen(function* () {
  const player = yield* Player;
  const music = yield* Effect.serviceOption(MusicSource);
  const booksAndShows = yield* Effect.serviceOption(BooksAndShowsSource);
  const updates = yield* player.observe;
  const { capabilities } = player;
  const listening = yield* startListening((item) =>
    Effect.mapError(
      item.medium === "music"
        ? withSource(music, "music", (source) => source.resolveTrack(item.id, capabilities))
        : withSource(booksAndShows, "books-and-shows", (source) =>
            source.resolveSpoken(
              { kind: item.medium === "audiobook" ? "book" : "episode", id: item.id },
              capabilities,
            ),
          ),
      mediaFailure,
    ),
  );
  const { playTracks, shuffleAlbum, prepare, play, pause, skip, seek, jump } = listening.commands;
  const { resumeQueue, add, move, remove, playAt, toggleShuffle, stepRepeat } = listening.commands;

  const commands = {
    player: {
      playAlbum: (...album: Parameters<typeof playTracks>) =>
        playerAction("play-album", playTracks(...album)),
      playTracks: (tracks: Parameters<typeof playTracks>[0], index: number) =>
        playerAction("play-tracks", playTracks(tracks, index)),
      playFavourites: (tracks: Parameters<typeof playTracks>[0], index: number) =>
        playerAction("play-favourites", playTracks(tracks, index)),
      shuffleAlbum: (tracks: Parameters<typeof shuffleAlbum>[0]) =>
        playerAction("shuffle-album", shuffleAlbum(tracks)),
      resumeQueue: (id: string) => playerAction("resume-queue", resumeQueue(id)),
      prepare: (...list: Parameters<typeof prepare>) => playerAction("prepare", prepare(...list)),
      play: playerAction("play", play),
      pause: playerAction("pause", pause),
      add: (...added: Parameters<typeof add>) => playerAction("add", add(...added)),
      move: (...track: Parameters<typeof move>) => playerAction("move", move(...track)),
      remove: (index: number) => playerAction("remove", remove(index)),
      playAt: (index: number) => playerAction("play-at", playAt(index)),
      toggleShuffle: playerAction("toggle-shuffle", toggleShuffle),
      stepRepeat: playerAction("step-repeat", stepRepeat),
      skip: (step: -1 | 1) => playerAction("skip", skip(step)),
      seek: (seconds: number) => playerAction("seek", seek(seconds)),
      jump: (seconds: number) => playerAction("jump", jump(seconds)),
    },
    music: {
      readQueue: logOperation(
        "command.music.read-queue",
        withSource(music, "music", ({ readQueue }) => readQueue ?? missingMusic),
      ),
      saveQueue: (place: Omit<QueuePlace, "savedAt">) =>
        logOperation(
          "command.music.save-queue",
          withSource(music, "music", ({ saveQueue }) => saveQueue?.(place) ?? missingMusic),
        ),
    },
    booksAndShows: {
      readProgress: (item: SpokenItem) =>
        logOperation(
          "command.books-and-shows.read-progress",
          withSource(booksAndShows, "books-and-shows", (source) => source.readProgress(item)),
        ),
      saveProgress: (item: SpokenItem, progress: Omit<Progress, "updatedAt">) =>
        logOperation(
          "command.books-and-shows.save-progress",
          withSource(booksAndShows, "books-and-shows", (source) =>
            source.saveProgress(item, progress),
          ),
        ),
    },
  };

  function remote(command: RemoteCommand) {
    switch (command.type) {
      case "play":
        return commands.player.play;
      case "pause":
        return commands.player.pause;
      case "next":
        return commands.player.skip(1);
      case "previous":
        return commands.player.skip(-1);
      case "seek":
        return commands.player.seek(command.positionSeconds);
      case "jump":
        return commands.player.jump(command.seconds);
      case "shuffle":
        return commands.player.toggleShuffle;
      case "repeat":
        return commands.player.stepRepeat;
      // Bind these to listening rules when car commands ship.
      case "change-speed":
      case "bookmark":
        return Effect.void;
    }
  }

  yield* Stream.runForEach(updates, (event) => {
    switch (event.type) {
      case "state":
        return listening.follow(event.state);
      case "failure":
        return Effect.sync(() => listening.fail(event.error));
      case "remote":
        // Playing can wait for a connection, and the state must go on changing meanwhile.
        return remote(event.command).pipe(
          Effect.catch((error) => Effect.sync(() => listening.fail(error))),
          Effect.forkScoped({ startImmediately: true }),
        );
    }
  }).pipe(Effect.forkScoped);
  return { state: listening.state, commands };
});

export type RunningCore = Effect.Success<typeof startCore>;
