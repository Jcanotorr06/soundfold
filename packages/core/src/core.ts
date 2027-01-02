import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { askSource } from "./ask-source.ts";
import { startBookmarks } from "./bookmarks.ts";
import { kindOfMedium } from "./medium-of-kind.ts";
import { currentItem, startListening } from "./listening.ts";
import { MusicOnDevice } from "./music-queue.ts";
import { logOperation, logProblem } from "./observability.ts";
import {
  defaultSkips,
  isSpoken,
  type Medium,
  type PlaybackItem,
  type PlaybackMedia,
  Player,
  PlayerFailure,
  type RemoteCommand,
} from "./player.ts";
import {
  BooksAndShowsSource,
  MusicSource,
  type BookBookmark,
  type QueueSharing,
  SourceFailure,
  type SpokenItem,
  type SpokenMedia,
  type BooksAndShowsSourceService,
  type UpNextEdit,
} from "./sources.ts";
import { SpokenOnDevice } from "./spoken-places.ts";
import type { SourceKind } from "./storage.ts";
import { startUpNext } from "./up-next.ts";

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

/** How much the length of a Book's file can differ between two times that the server is asked. */
const SAME_LENGTH_SECONDS = 1;

/** More than any player loads ahead. */
const MOST_FORMATS = 10;

const missingSpoken = Effect.fail(new SourceMissing({ source: "books-and-shows" }));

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
    case "replacement-confirmation-required":
    case "removal-failed":
    case "unsupported-version":
    case "refused":
    case "invalid-reply":
    case "credential-storage":
      return new PlayerFailure({ reason: "unavailable" });
  }
}

/** Why what plays can't go on, if that is the Source's fault. */
const sourceProblem = (source: Parameters<typeof askSource>[0]) =>
  Effect.map(
    askSource(source),
    (failure) =>
      failure &&
      new PlayerFailure({
        reason: failure.reason === "sign-in-required" ? "sign-in-required" : "connection",
      }),
  );

/** What the last check of a Source can have found that also keeps its audio away. */
const awayReasons = new Set<SourceFailure["reason"] | undefined>([
  "offline",
  "unreachable",
  "untrusted-certificate",
  "server-error",
]);

/** Nothing if the Source can't share it. */
const queueSharingOf = (source: typeof MusicSource.Service): QueueSharing | undefined => {
  const { readQueue, saveQueue, readNowPlaying, reportNowPlaying, reportStopped } = source;
  const { clockAhead } = source;
  return readQueue && saveQueue && readNowPlaying && reportNowPlaying && reportStopped
    ? {
        readQueue,
        saveQueue,
        readNowPlaying,
        reportNowPlaying,
        reportStopped,
        ...(clockAhead && { clockAhead }),
      }
    : undefined;
};

const playerAction = <Value>(
  name: string,
  action: Effect.Effect<Value, PlayerFailure>,
  /** What the listener chose. */
  item?: { readonly kind: "track" | "book" | "episode"; readonly id: string },
) => logOperation(`command.player.${name}`, action, () => ({ item }));

/**
 * Start once in the app's scope. Either Source may be absent at startup. Closing the scope pauses what is
 * playing, as when another browser tab takes over.
 */
export const startCore = Effect.gen(function* () {
  const player = yield* Player;
  const music = yield* Effect.serviceOption(MusicSource);
  const booksAndShows = yield* Effect.serviceOption(BooksAndShowsSource);
  const musicOnDevice = Option.getOrUndefined(yield* Effect.serviceOption(MusicOnDevice));
  const spokenOnDevice = Option.getOrUndefined(yield* Effect.serviceOption(SpokenOnDevice));
  const {
    readAllBookmarks,
    saveBookmark: sendBookmark,
    removeBookmark,
    readUpNext,
    changeUpNext,
  } = Option.getOrUndefined(booksAndShows) ?? {};
  const bookmarks =
    spokenOnDevice && readAllBookmarks && sendBookmark && removeBookmark
      ? yield* startBookmarks(
          { readAllBookmarks, saveBookmark: sendBookmark, removeBookmark },
          spokenOnDevice,
        )
      : undefined;
  const upNext =
    spokenOnDevice && readUpNext && changeUpNext
      ? yield* startUpNext({ readUpNext, changeUpNext }, spokenOnDevice)
      : undefined;
  const updates = yield* player.observe;
  const { capabilities } = player;
  const resolveSpoken = (media: SpokenMedia) =>
    withSource(booksAndShows, "books-and-shows", (source) =>
      source.resolveSpoken(media, capabilities),
    );
  const onDeviceFor = ({ medium }: PlaybackItem) =>
    medium === "music" ? musicOnDevice : spokenOnDevice;
  /** What was last found to play for each item that was loaded lately, as the type of its file. */
  const formats = new Map<string, string>();
  const findDownload = Effect.fnUntraced(function* (item: PlaybackItem) {
    const { id, medium, parts, durationSeconds } = item;
    const { downloads } = onDeviceFor(item) ?? {};
    const files = yield* downloads?.find({ kind: kindOfMedium[medium], id }) ?? Effect.undefined;
    if (!files) return undefined;
    const lengths = parts ?? [durationSeconds];
    const isSameLength = (saved: number | undefined, index: number) =>
      saved === undefined || Math.abs(saved - (lengths[index] ?? 0)) < SAME_LENGTH_SECONDS;
    const isChanged =
      medium === "audiobook" &&
      (files.length !== lengths.length ||
        !files.every(({ durationSeconds: saved }, index) => isSameLength(saved, index)));
    // The server has other files for the Book by now, where its Chapters and Places are elsewhere.
    if (isChanged) return undefined;
    const withLength = (file: (typeof files)[number], index: number) => ({
      ...file,
      durationSeconds: lengths[index] ?? durationSeconds,
    });
    const [first, ...others] = files;
    return {
      files: [withLength(first, 0), ...others.map((file, index) => withLength(file, index + 1))],
    } satisfies PlaybackMedia;
  });
  const findProblem = ({ medium }: PlaybackItem) =>
    sourceProblem(
      medium === "music" ? Option.getOrUndefined(music) : Option.getOrUndefined(booksAndShows),
    );
  /**
   * Lets something that isn't Downloaded stop at once while its Source is away, instead of after a long
   * silence. The last check can be out of date, and a phone can also be wrong about being offline. So the
   * Source itself is asked.
   */
  const stopIfAway = Effect.fnUntraced(function* (item: PlaybackItem) {
    const device = onDeviceFor(item);
    if (!device?.downloads) return;
    if (!awayReasons.has(device.connection.getState().reachability?.failure)) return;
    const problem = yield* findProblem(item);
    if (problem?.reason === "connection")
      return yield* new PlayerFailure({ reason: "not-downloaded", item });
  });
  const listening = yield* startListening(
    (item) => {
      const { id, medium, showId } = item;
      const stream =
        medium === "music"
          ? withSource(music, "music", (source) => source.resolveTrack(id, capabilities))
          : medium === "audiobook"
            ? resolveSpoken({ kind: "book", id })
            : showId === undefined
              ? Effect.die("An Episode came without its Show.")
              : resolveSpoken({ kind: "episode", id, showId });
      return Effect.gen(function* () {
        const media =
          // From this device if it is there, without asking the server anything.
          (yield* findDownload(item)) ??
          (yield* Effect.andThen(stopIfAway(item), Effect.mapError(stream, mediaFailure)));
        const [{ contentType = "unknown type", codec }] = media.files;
        formats.delete(id);
        formats.set(id, codec === undefined ? contentType : `${contentType} ${codec}`);
        const [oldest] = formats.keys();
        if (formats.size > MOST_FORMATS && oldest !== undefined) formats.delete(oldest);
        return media;
      });
    },
    upNext,
    Option.getOrUndefined(Option.map(music, queueSharingOf)),
    (item) =>
      Effect.flatMap(findDownload(item), (media) =>
        // The server has nothing to do with a file on this device.
        media ? Effect.undefined : findProblem(item),
      ),
    (item) =>
      onDeviceFor(item)?.downloads
        ? Effect.map(findDownload(item), (media) => media !== undefined)
        : Effect.undefined,
  );
  /** For what the listener does with something that goes on playing, other than changing the Queue. */
  const takingOver = <Value>(name: string, action: Effect.Effect<Value, PlayerFailure>) =>
    playerAction(name, Effect.tap(action, listening.takeOver));
  const { playTracks, playShuffled, prepare, play, pause, setSleepTimer } = listening.commands;
  const { skip, seek, jump, setSpeed, stepSpeed } = listening.commands;
  const { playSpoken, resumeFromDevice, markFinished, goToChapter, skipChapter } =
    listening.commands;
  const { setShowSpeed, setAutoPlay } = listening.commands;
  const { goToBookmark, resume, dismiss, pickUp } = listening.commands;
  const bookmarkPosition = logOperation(
    "command.player.bookmark-position",
    listening.commands.bookmarkPosition.pipe(
      Effect.map((spot) => {
        if (!spot) return undefined;
        const saved = bookmarks?.state
          .getState()
          ?.get(spot.bookId)
          ?.find(({ positionSeconds }) => positionSeconds === spot.positionSeconds);
        return { ...spot, ...(saved && { savedTitle: saved.title }) };
      }),
    ),
  );
  const saveBookmark = (bookmark: BookBookmark, keepTitle = false) =>
    Effect.suspend(() =>
      bookmarks && listening.state.getState().book?.id === bookmark.bookId
        ? bookmarks.save(bookmark, keepTitle)
        : Effect.succeed(false),
    );
  const { resumeQueue, add, move, remove, playAt, toggleShuffle, stepRepeat } = listening.commands;

  /** Changes the Track, or skips by the set lengths in a Book or an Episode. */
  const step = (direction: -1 | 1) =>
    Effect.suspend(() => {
      const { item } = listening.state.getState().player;
      if (!isSpoken(item)) return skip(direction);
      const { backSeconds, forwardSeconds } = item?.skips ?? defaultSkips;
      return jump(direction === 1 ? forwardSeconds : -backSeconds);
    });

  const commands = {
    upNext: (edit: UpNextEdit) => upNext?.edit(edit) ?? Effect.succeed(false),
    player: {
      playAlbum: (...album: Parameters<typeof playTracks>) =>
        playerAction("play-album", playTracks(...album)),
      playTracks: (tracks: Parameters<typeof playTracks>[0], index: number) => {
        const chosen = tracks[index];
        return playerAction(
          "play-tracks",
          playTracks(tracks, index),
          chosen && { kind: "track", id: chosen.id },
        );
      },
      playShuffled: (tracks: Parameters<typeof playShuffled>[0]) =>
        playerAction("play-shuffled", playShuffled(tracks)),
      playBook: (id: string) => {
        const book = { kind: "book", id } as const;
        return playerAction("play-book", playSpoken(book), book);
      },
      playEpisode: (id: string) => {
        const episode = { kind: "episode", id } as const;
        return playerAction("play-episode", playSpoken(episode), episode);
      },
      /** Goes on from the Place that `placeToRecover` gives for this device. */
      resumeFromDevice: (item: SpokenItem) =>
        playerAction("resume-from-device", resumeFromDevice(item), item),
      markFinished: (item: SpokenItem, finished: boolean) =>
        playerAction("mark-finished", markFinished(item, finished)),
      setShowSpeed: (showId: string, speed: number) =>
        playerAction("set-show-speed", setShowSpeed(showId, speed)),
      setAutoPlay: (showId: string, on: boolean) =>
        playerAction("set-auto-play", setAutoPlay(showId, on)),
      goToChapter: (index: number) => playerAction("go-to-chapter", goToChapter(index)),
      bookmarkPosition,
      saveBookmark: (bookmark: BookBookmark) => saveBookmark(bookmark),
      removeBookmark: (bookId: string, positionSeconds: number) =>
        Effect.suspend(() =>
          bookmarks && listening.state.getState().book?.id === bookId
            ? bookmarks.remove(bookId, positionSeconds)
            : Effect.succeed(false),
        ),
      goToBookmark: (bookId: string, positionSeconds: number) =>
        playerAction("go-to-bookmark", goToBookmark(bookId, positionSeconds)),
      skipChapter: (direction: -1 | 1) => playerAction("skip-chapter", skipChapter(direction)),
      resume: (medium: Medium) => playerAction("resume", resume(medium)),
      pickUp: (item: Parameters<typeof pickUp>[0]) => playerAction("pick-up", pickUp(item)),
      dismiss: (medium: Medium) => playerAction("dismiss", dismiss(medium)),
      resumeQueue: (id: string) => playerAction("resume-queue", resumeQueue(id)),
      prepare: (...list: Parameters<typeof prepare>) => playerAction("prepare", prepare(...list)),
      play: playerAction("play", play),
      pause: playerAction("pause", Effect.andThen(listening.takeOverOnStop, pause)),
      setSleepTimer: (choice: Parameters<typeof setSleepTimer>[0]) =>
        takingOver("set-sleep-timer", setSleepTimer(choice)),
      add: (...added: Parameters<typeof add>) => playerAction("add", add(...added)),
      move: (...track: Parameters<typeof move>) => playerAction("move", move(...track)),
      remove: (index: number) => playerAction("remove", remove(index)),
      playAt: (index: number) => takingOver("play-at", playAt(index)),
      toggleShuffle: playerAction("toggle-shuffle", toggleShuffle),
      stepRepeat: takingOver("step-repeat", stepRepeat),
      previous: takingOver("previous", step(-1)),
      next: takingOver("next", step(1)),
      skip: (direction: -1 | 1) => takingOver("skip", skip(direction)),
      seek: (seconds: number) => takingOver("seek", seek(seconds)),
      jump: (seconds: number) => takingOver("jump", jump(seconds)),
      setSpeed: (speed: number) => playerAction("set-speed", setSpeed(speed)),
      stepSpeed: playerAction("step-speed", stepSpeed),
    },
    booksAndShows: {
      retryProgress: listening.retryProgress,
      readProgress: (item: SpokenMedia) =>
        logOperation(
          "command.books-and-shows.read-progress",
          withSource(
            booksAndShows,
            "books-and-shows",
            ({ readProgress }) => readProgress?.(item) ?? missingSpoken,
          ),
        ),
      saveProgress: (...[item, progress]: Parameters<BooksAndShowsSourceService["saveProgress"]>) =>
        logOperation(
          "command.books-and-shows.save-progress",
          withSource(
            booksAndShows,
            "books-and-shows",
            ({ saveProgress }) => saveProgress?.(item, progress) ?? missingSpoken,
          ),
        ),
    },
  };

  function remote(command: RemoteCommand) {
    const { item } = listening.state.getState().player;
    const { backSeconds, forwardSeconds } = item?.skips ?? defaultSkips;
    switch (command.type) {
      case "play":
        return playerAction("play", listening.playUnseen);
      case "pause":
        return commands.player.pause;
      case "next":
        return commands.player.next;
      case "previous":
        return commands.player.previous;
      case "skip-back":
        return commands.player.jump(-backSeconds);
      case "skip-forward":
        return commands.player.jump(forwardSeconds);
      case "seek":
        return commands.player.seek(command.positionSeconds);
      case "shuffle":
        return commands.player.toggleShuffle;
      case "repeat":
        return commands.player.stepRepeat;
      case "change-speed":
        return commands.player.stepSpeed;
      case "previous-chapter":
        return commands.player.skipChapter(-1);
      case "next-chapter":
        return commands.player.skipChapter(1);
      case "bookmark":
        return Effect.gen(function* () {
          const title = spokenOnDevice?.bookmarkTitle;
          if (!title) return;
          const spot = yield* commands.player.bookmarkPosition;
          if (!spot) return;
          yield* saveBookmark(
            { bookId: spot.bookId, positionSeconds: spot.positionSeconds, title: title(spot) },
            true,
          );
        });
    }
  }

  /** The one place that keeps what a player said, because the names that could be in it are known here. */
  const logPlaybackFailure = (error: PlayerFailure) => {
    const item = error.item ?? listening.state.getState().player.item;
    return logProblem("player.failed", {
      error,
      item: item && { kind: kindOfMedium[item.medium], id: item.id },
      detail: error.detail && {
        message: Redacted.value(error.detail),
        hide: item ? [item.title, item.secondLine ?? ""] : [],
      },
    });
  };

  yield* Stream.runForEach(updates, (event) => {
    switch (event.type) {
      case "state":
        return listening.follow(event.state);
      case "sleep-timer":
        return listening.showSleepTimer(event.timer);
      case "failure":
        return listening.followFailure(event.error, logPlaybackFailure);
      case "remote":
        // Playing can wait for a connection, and the state must go on changing meanwhile.
        return remote(event.command).pipe(
          Effect.catch((error) => Effect.sync(() => listening.failCommand(error))),
          Effect.forkScoped({ startImmediately: true }),
        );
    }
  }).pipe(Effect.forkScoped);
  return {
    state: listening.state,
    /** The type and codec of what is current, once it was loaded. */
    audioFormat: () => formats.get(currentItem(listening.state.getState())?.id ?? ""),
    commands,
    /** Shows what was listened to last on any device, unless something plays. For when the app comes back. */
    lookElsewhere: listening.lookElsewhere,
    /** A Queue that couldn't be saved for the other devices is compared and saved now. */
    retryQueue: listening.retryQueue,
    upNext: upNext && {
      state: upNext.state,
      refresh: upNext.refresh,
      setForeground: upNext.setForeground,
    },
    bookmarks: bookmarks && {
      state: bookmarks.state,
      refresh: bookmarks.refresh,
      setForeground: bookmarks.setForeground,
    },
  };
});

export type RunningCore = Effect.Success<typeof startCore>;
