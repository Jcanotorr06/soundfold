import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { createStore } from "zustand/vanilla";
import { logOperation } from "./observability.ts";
import {
  Player,
  PlayerFailure,
  type PlaybackItem,
  type PlaybackPlan,
  type PlaybackStart,
  type RemoteCommand,
} from "./player.ts";
import {
  BooksAndShowsSource,
  MusicSource,
  type AudioCapabilities,
  type Progress,
  type QueuePlace,
  type SourceEffect,
  type SourceFailure,
  type SpokenItem,
} from "./sources.ts";
import type { SourceKind } from "./storage.ts";

export class SourceMissing extends Data.TaggedError("SourceMissing")<{
  readonly source: SourceKind;
}> {}

export interface LastListeningService {
  /**
   * What Play carries on with while nothing is loaded, as after Android closed the app. Nothing is
   * heard before this answers, so it can first look for a newer Place. It must answer in about a
   * second, with the device's own Place if the server says nothing.
   * docs/listening.md#checking-for-a-newer-place
   */
  readonly find: Effect.Effect<
    | (Pick<PlaybackPlan, "items" | "start"> & { readonly capabilities: AudioCapabilities })
    | undefined
  >;
}

export const LastListening = Context.Service<LastListeningService>("@soundfold/core/LastListening");

function withSource<S, A>(
  source: Option.Option<S>,
  kind: SourceKind,
  use: (source: S) => SourceEffect<A>,
): Effect.Effect<A, SourceMissing | SourceFailure> {
  return Option.isSome(source)
    ? use(source.value)
    : Effect.fail(new SourceMissing({ source: kind }));
}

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

const playerAction = (name: string, action: Effect.Effect<void, PlayerFailure>) =>
  logOperation(`command.player.${name}`, action);

/**
 * Start once in the app's scope. Either Source may be absent at startup. Closing the scope pauses what is
 * playing, as when another browser tab takes over.
 */
export const startCore = Effect.gen(function* () {
  const player = yield* Player;
  const music = yield* Effect.serviceOption(MusicSource);
  const booksAndShows = yield* Effect.serviceOption(BooksAndShowsSource);
  const lastListening = yield* Effect.serviceOption(LastListening);
  /** Looks for what to carry on with, until a pause or another list. */
  const carryingOn = yield* FiberHandle.make<void>();
  const updates = yield* player.observe;
  const initial = yield* player.snapshot;
  yield* Effect.addFinalizer(() => Effect.ignore(player.pause));
  const store = createStore(() => ({
    player: initial,
    playbackFailure: undefined as PlayerFailure | undefined,
  }));

  const prepare = (
    items: ReadonlyArray<PlaybackItem>,
    start: PlaybackStart,
    capabilities: AudioCapabilities,
  ) =>
    playerAction(
      "prepare",
      player.prepare({
        items,
        start,
        resolve: (item) =>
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
      }),
    );

  const commands = {
    player: {
      prepare: (...plan: Parameters<typeof prepare>) =>
        Effect.andThen(FiberHandle.clear(carryingOn), prepare(...plan)),
      play: playerAction("play", player.play),
      pause: Effect.andThen(FiberHandle.clear(carryingOn), playerAction("pause", player.pause)),
      updateUpcoming: (items: ReadonlyArray<PlaybackItem>) =>
        playerAction("update-upcoming", player.updateUpcoming(items)),
      skip: (step: -1 | 1) =>
        playerAction(
          "skip",
          Effect.flatMap(player.snapshot, ({ index }) => player.skipTo(index + step)),
        ),
      seek: (seconds: number) => playerAction("seek", player.seek(seconds)),
      jump: (seconds: number) =>
        playerAction(
          "jump",
          Effect.flatMap(player.snapshot, (state) =>
            player.seek(
              Math.min(
                state.item?.durationSeconds ?? 0,
                Math.max(0, state.positionSeconds + seconds),
              ),
            ),
          ),
        ),
    },
    music: {
      readQueue: logOperation(
        "command.music.read-queue",
        withSource(music, "music", (source) => source.readQueue),
      ),
      saveQueue: (place: Omit<QueuePlace, "savedAt">) =>
        logOperation(
          "command.music.save-queue",
          withSource(music, "music", (source) => source.saveQueue(place)),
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

  const showFailure = Effect.catch((error: PlayerFailure) =>
    Effect.sync(() => store.setState({ playbackFailure: error })),
  );
  const carryOn = Effect.gen(function* () {
    if (Option.isNone(lastListening)) return yield* commands.player.play;
    const last = yield* lastListening.value.find;
    if (!last) return;
    yield* prepare(last.items, last.start, last.capabilities);
    yield* commands.player.play;
  }).pipe(showFailure);

  function remoteWhileIdle({ type }: RemoteCommand) {
    if (type === "play") return FiberHandle.run(carryingOn, carryOn, { onlyIfMissing: true });
    // There is nothing to skip or seek in.
    return type === "pause" ? commands.player.pause : Effect.void;
  }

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
      // Bind these to listening rules when car commands ship.
      case "change-speed":
      case "bookmark":
        return Effect.void;
    }
  }

  yield* Stream.runForEach(updates, (event) => {
    switch (event.type) {
      case "state":
        return Effect.sync(() =>
          store.setState({
            player: event.state,
            ...(event.state.status !== "failed" ? { playbackFailure: undefined } : {}),
          }),
        );
      case "failure":
        return Effect.sync(() => store.setState({ playbackFailure: event.error }));
      case "remote":
        // Playing can wait for a connection, and the state must go on changing meanwhile.
        return player.snapshot.pipe(
          Effect.flatMap(({ status }) =>
            status === "idle" ? remoteWhileIdle(event.command) : remote(event.command),
          ),
          showFailure,
          Effect.forkScoped({ startImmediately: true }),
        );
    }
  }).pipe(Effect.forkScoped);
  return { state: { getState: store.getState, subscribe: store.subscribe }, commands };
});

export type RunningCore = Effect.Success<typeof startCore>;
