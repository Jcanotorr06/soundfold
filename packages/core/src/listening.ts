import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Random from "effect/Random";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { progressId } from "./book-views.ts";
import { toMusicItem } from "./album-items.ts";
import {
  type KeptQueue,
  makeId,
  MusicOnDevice,
  type MusicOnDeviceService,
  openKeptQueue,
  type QueueChange,
  type QueueSharingState,
  queueWithout,
  type RecentQueue,
  type TrackListening,
} from "./music-queue.ts";
import type { RemovedTracks } from "./music-library.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import { logProblem } from "./observability.ts";
import {
  idlePlayer,
  type Medium,
  mediums,
  type PlaybackItem,
  type PlaybackPlan,
  type PlaybackStart,
  Player,
  PlayerFailure,
  isOutOfReach,
  type PlayerSnapshot,
  type Repeat,
  type SleepTimer,
  type SleepTimerChoice,
  type SleepTimerEnd,
  silenceLimits,
} from "./player.ts";
import {
  accountChangesOf,
  accountOf,
  isSameAccount,
  openAccountOf,
  type SourceDetails,
} from "./source-connection.ts";
import {
  type AddedWhere,
  addTracks,
  leaveOut,
  MOST_TRACKS,
  moveTrack,
  type QueueOrder,
  removeTrack,
  shuffleTracks,
  unshuffleTracks,
} from "./queue-order.ts";
import { queueGainsDb, type ReplayGain } from "./replay-gain.ts";
import {
  CHECK_AFTER_MILLIS,
  type Elsewhere,
  hasSameTracks,
  isPlayedLater,
  LOOK_EVERY_MILLIS,
  NOTICEABLE_SECONDS,
} from "./latest-listening.ts";
import { deviceOf, startSharedQueue } from "./shared-queue.ts";
import type {
  Book,
  Progress,
  QueueSharing,
  SharedQueue,
  SpokenItem,
  SpokenMedia,
  Track,
} from "./sources.ts";
import { episodeCoverId, toBookItem, toEpisodeItem } from "./spoken-items.ts";
import {
  chapterAt,
  type EpisodeInShow,
  isAtEnd,
  isDismissed,
  isFinishedElsewhere,
  isEpisode,
  isSameItem,
  LANDING_SECONDS,
  mediaOf,
  mediumOf,
  nextSpeed,
  openSpokenPlaces,
  secondsBack,
  type Spoken,
  SpokenOnDevice,
  type SpokenPlace,
  toSpeed,
  whereItGoesOn,
} from "./spoken-places.ts";
import { startSpokenProgress } from "./spoken-progress.ts";
import type { startUpNext } from "./up-next.ts";

export interface LastListeningService {
  /**
   * What Play carries on with while nothing is loaded, as after Android closed the app. Nothing is heard
   * before this answers. It is there for a measurement, which makes up the newer Place. Without it, or
   * without an answer, the core asks the Sources. docs/listening.md#checking-for-a-newer-place
   */
  readonly find: Effect.Effect<Pick<PlaybackPlan, "items" | "start"> | undefined>;
}

export const LastListening = Context.Service<LastListeningService>("@soundfold/core/LastListening");

/** A Medium that was set aside, by the Track, Book or Episode it goes on with, and where. */
export type Parked = { readonly positionSeconds: number } & (
  | { readonly medium: "music"; readonly track: Track }
  | { readonly medium: "audiobook"; readonly book: Book }
  | { readonly medium: "podcast"; readonly episode: EpisodeInShow }
);

/** Something to carry on with once something else has ended. At most one of each Medium. */
export type Offer = Parked & {
  /** It comes after what ended, and may not have been begun. The others were Parked. */
  readonly isNext?: true;
  /** What a next Book is in the series that both are in. */
  readonly series?: Book["series"][number];
};

type PlaceIn = Pick<SpokenPlace, "positionSeconds" | "finished">;
/** The Place of this device and the one that is shared, while nobody can tell which was heard last. */
export interface RecoverablePlace {
  readonly device: PlaceIn;
  readonly server: PlaceIn;
}

export type ListeningState = {
  readonly sleepTimer: SleepTimer | undefined;
  readonly sleepTimeLeft: number | undefined;
  /** What is played and where. A Queue that was found again shows as paused before a player has it. */
  readonly player: PlayerSnapshot;
  /** The Tracks of the Queue. `player.index` is the current one. */
  readonly queue: ReadonlyArray<Track> | undefined;
  /** Both belong to the Queue, and stay on this device. */
  readonly shuffled: boolean;
  readonly repeat: Repeat;
  /** What other Queues replaced, the latest first. */
  readonly recentQueues: ReadonlyArray<RecentQueue>;
  /** The Book or the Episode that is played instead of a Queue. Never both. */
  readonly book: Book | undefined;
  readonly episode: EpisodeInShow | undefined;
  /** The other Mediums that can be resumed, the latest first. At most one of each, and two in all. */
  readonly parked: ReadonlyArray<Parked>;
  /**
   * What to carry on with in place of what is current, because that has ended. Empty when nothing has, and
   * when nothing is left to offer. `resume` goes on with one. docs/screens.md#when-playback-ends
   */
  readonly offers: ReadonlyArray<Offer>;
  /** Where the listener is in each Book that was played on this device, by its ID. */
  readonly bookPlaces: ReadonlyMap<string, SpokenPlace>;
  /** The Books and Episodes with a second Place, by what `progressId` gives. `placeToRecover` reads it. */
  readonly recoverable: ReadonlyMap<string, RecoverablePlace>;
  /** How fast each Show plays that has a speed of its own, by its ID. */
  readonly showSpeeds: ReadonlyMap<string, number>;
  /** The Shows whose next Episode doesn't play by itself, by their IDs. */
  readonly showsWithoutAutoPlay: ReadonlySet<string>;
  /** Whether what was played before is still being looked for, so nobody knows yet that there is nothing. */
  readonly isLooking: boolean;
  /** Whether Play was pressed and still waits to hear if another device has a newer Place. */
  readonly isChecking: boolean;
  readonly playbackFailure: PlayerFailure | undefined;
};

/** The current Track of the Queue, or nothing while there is no Queue. */
export const currentTrack = ({ queue, player }: ListeningState) => queue?.[player.index];

/** The Book or the Episode that is played, or nothing. */
export const currentSpoken = ({ book, episode }: ListeningState) => book ?? episode;

/** Which Chapter of the current Book its Place is in. It is -1 when there is none. */
export const currentChapter = ({ book, player }: ListeningState) =>
  book ? chapterAt(book, player.positionSeconds) : -1;

export const sleepTimerMinutes = [15, 30, 45, 60] as const;
export const sleepMinutesAllowed = (minutes: number) =>
  Number.isSafeInteger(minutes) && minutes > 0 && Number.isSafeInteger(minutes * 60_000);

export function sleepSecondsLeft({ sleepTimer, sleepTimeLeft, player }: ListeningState) {
  if (!sleepTimer) return undefined;
  if (sleepTimer.kind === "time") return sleepTimeLeft;
  return Math.ceil(Math.max(0, sleepTimer.positionSeconds - player.positionSeconds) / player.speed);
}

/** The end that can be chosen for the current Medium and Place. */
export function sleepTimerEnd(
  book: Book | undefined,
  { item, positionSeconds }: PlayerSnapshot,
): SleepTimerEnd | undefined {
  if (!item || !(positionSeconds < item.durationSeconds)) return undefined;
  if (item.medium === "music") return "track";
  if (item.medium === "podcast") return "episode";
  return book?.chapters.some((chapter) => chapter.startSeconds <= positionSeconds)
    ? "chapter"
    : undefined;
}

/** Whether Next has nowhere to go. */
export const isLastTrack = ({ queue, player, repeat }: ListeningState) =>
  queue === undefined || (repeat !== "queue" && player.index + 1 >= queue.length);

/** What to say about playback. While the Source is asked, it isn't known yet whether it has stopped. */
export const shownStatus = ({ player, isChecking }: ListeningState) =>
  isChecking ? undefined : player.status;

/** Whether playback stopped because of a problem, so that Play tries again. */
export const hasFailed = (state: ListeningState) => shownStatus(state) === "failed";

/** Whether something is meant to be heard, also while the connection is down. */
export const isPlaying = ({ player: { status } }: Pick<ListeningState, "player">) =>
  status === "playing" || status === "reconnecting";

/**
 * What **Resume from this device** offers for a Book or an Episode, if anything. Nothing while it plays,
 * because the listener is hearing one of the two. docs/failures-and-diagnostics.md#progress-cant-be-verified
 */
export function placeToRecover(state: ListeningState, item: SpokenItem) {
  const current = isPlaying(state) ? currentSpoken(state) : undefined;
  return current && isSameItem(mediaOf(current), item)
    ? undefined
    : state.recoverable.get(progressId(item));
}

/** Whether a press pauses: something is meant to be heard, or is about to be. */
export const willPause = (state: ListeningState) => state.isChecking || isPlaying(state);

/** How much is behind a Place, from 0 to 1. */
export const shareOf = (positionSeconds: number, durationSeconds: number) =>
  durationSeconds > 0 ? Math.min(1, positionSeconds / durationSeconds) : 0;

/** How much of the current item is behind its Place, from 0 to 1. */
export const playedShare = ({
  player: { positionSeconds, item },
}: Pick<ListeningState, "player">) => shareOf(positionSeconds, item?.durationSeconds ?? 0);

/** While something plays, its Place is saved each time it has moved this far. */
const SAVE_EVERY_SECONDS = 5;
/** Something bigger is wrong when this many Tracks in a row are broken. */
const MOST_BROKEN = 3;
/** The cause of the notice that playback stopped. There is one at a time. */
const STOPPED = "playback";
/** What else is told about each kind of Source. It is over once that Source was removed. */
const musicNotices = [
  "queue-replaced",
  "queue-full",
  "recent-queues-unreadable",
  "favourite-refused",
  "favourite-unsaved",
  "favourites-damaged",
  "playlist-refused",
  "playlist-unsaved",
  "playlists-damaged",
  "download-unsaved",
] as const;
const spokenNotices = [
  "places-damaged",
  "completion-unsaved",
  "bookmark-refused",
  "bookmark-unsaved",
  "bookmarks-damaged",
  "up-next-damaged",
  "up-next-refused",
  "up-next-unsaved",
] as const;
/** Names the notice about one broken Track. */
const causeOf = ({ id }: Pick<PlaybackItem, "id">) => `track:${id}` as const;
/** A cover for the lock screen isn't worth a longer silence. */
const COVER_WAIT = "500 millis";

/** A second tap this soon belongs to the first. It is how long Windows waits for a double-click. */
const DOUBLE_TAP_MILLIS = 500;

/** The way back from a Chapter is offered until this much was listened to. docs/screens.md#notices */
const WAY_BACK_SECONDS = 60;

/** The Track, the Book or the Episode that a Parked Medium goes on with. */
export function parkedItem(parked: Parked) {
  return parked.medium === "music" ? parked.track : parkedSpoken(parked);
}

const parkedSpoken = (parked: Exclude<Parked, { readonly medium: "music" }>) =>
  parked.medium === "audiobook" ? parked.book : parked.episode;

/** What is played: the Book, the Episode or the current Track. */
export const currentItem = (state: ListeningState) => currentSpoken(state) ?? currentTrack(state);

/** What a screen shows of one Medium: what it is at, and its Place in that. */
export interface ListeningLine {
  readonly medium: Medium;
  readonly title: string;
  /** The artist, the authors or the Show. */
  readonly by: string;
  readonly coverId: string | undefined;
  readonly chapters: Book["chapters"];
  /** The Chapter that the Place is in, or -1 without one. */
  readonly chapter: number;
  readonly positionSeconds: number;
  readonly durationSeconds: number;
}

export function listeningLine(
  item: Track | Book | EpisodeInShow,
  positionSeconds: number,
): ListeningLine {
  const { title, durationSeconds } = item;
  const line = { title, durationSeconds, positionSeconds, chapters: [], chapter: -1 };
  if ("albumId" in item)
    return { ...line, medium: "music", by: item.artist, coverId: item.coverId };
  if (isEpisode(item))
    return { ...line, medium: "podcast", by: item.show.title, coverId: item.show.coverId };
  return {
    ...line,
    medium: "audiobook",
    by: item.authors.join(", "),
    coverId: item.coverId,
    chapters: item.chapters,
    chapter: chapterAt(item, positionSeconds),
  };
}

/** What a screen shows of a Parked Medium. */
export const parkedLine = (parked: Parked) =>
  listeningLine(parkedItem(parked), parked.positionSeconds);

/** Whether anything is current or Parked. Before that, Home has a welcome instead of lines. */
export const hasLines = (state: ListeningState) =>
  currentItem(state) !== undefined || state.parked.length > 0;

/** Whose cover it is. Books and Shows share theirs. */
export const coversOf = (medium: Medium) => (medium === "music" ? "music" : "books");

/** The cover that lights the player: that of the first offer, or else of what is current. */
export function playerCover(state: ListeningState) {
  const [offer] = state.offers;
  const item = currentItem(state);
  const line = offer ? parkedLine(offer) : item && listeningLine(item, 0);
  return line && ({ coverId: line.coverId, library: coversOf(line.medium) } as const);
}

const isSameParked = (one: Parked, other: Parked | undefined) =>
  other !== undefined &&
  parkedItem(one) === parkedItem(other) &&
  one.positionSeconds === other.positionSeconds;
/** An unchanged list stays the same one, so that screens can compare it. */
const unlessSame = <One extends Parked>(before: ReadonlyArray<One>, now: ReadonlyArray<One>) =>
  before.length === now.length && now.every((one, at) => isSameParked(one, before[at]))
    ? before
    : now;

const spokenAt = (spoken: Spoken, positionSeconds: number) =>
  isEpisode(spoken)
    ? ({ medium: "podcast", episode: spoken, positionSeconds } as const)
    : ({ medium: "audiobook", book: spoken, positionSeconds } as const);

const isSamePlaceIn = (one: PlaceIn, other: PlaceIn) =>
  one.positionSeconds === other.positionSeconds && one.finished === other.finished;

const noOffers: ReadonlyArray<Offer> = [];

const coverIdOf = (spoken: Spoken) => (isEpisode(spoken) ? episodeCoverId(spoken) : spoken.coverId);

const beginning: PlaybackStart = { index: 0, positionSeconds: 0 };
const emptyQueue: Omit<KeptQueue, "owner"> = {
  tracks: [],
  unshuffled: undefined,
  repeat: "off",
  place: beginning,
};

/** What a Place keeps of the server's. Only an answer can say that it has none. */
const knownOf = (
  progress: Progress | undefined,
  read: Option.Option<unknown>,
): Pick<SpokenPlace, "serverTime" | "serverPlace"> => {
  if (!progress) return Option.isSome(read) ? { serverTime: null } : {};
  return serverSaid(progress);
};

const serverSaid = ({
  updatedAt,
  positionSeconds,
  finished,
}: NonNullable<SpokenPlace["unsettled"]>) =>
  updatedAt === null
    ? { serverTime: null }
    : { serverTime: updatedAt, serverPlace: { positionSeconds, finished } };

const nextRepeat: Record<Repeat, Repeat> = { off: "queue", queue: "track", track: "off" };

/** Gives the player its commands in this order. None waits for the one before. */
const together = (...commands: ReadonlyArray<Effect.Effect<void, PlayerFailure>>) =>
  Effect.all(commands, { concurrency: "unbounded", discard: true });

const awaitCover = (
  covers: Pick<MusicOnDeviceService["covers"], "shown" | "load"> | undefined,
  coverId: string | undefined,
) =>
  !covers || coverId === undefined || covers.shown(coverId) !== undefined
    ? Effect.void
    : Effect.asVoid(Effect.timeoutOption(covers.load(coverId), COVER_WAIT));

const changesOf = <State, Value>(
  settings: Pick<StoreApi<State>, "subscribe">,
  select: (state: State) => Value,
) =>
  Stream.callback<Value>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => settings.subscribe((state) => Queue.offerUnsafe(queue, select(state)))),
      (unsubscribe) => Effect.sync(unsubscribe),
    ),
  );

/** Where this device was before it went on from a Place that another one left. */
type Origin =
  | {
      queue: KeptQueue;
      /** What it became if another Queue took its place. */
      recent?: RecentQueue | undefined;
      /** The listener doesn't want the way back. */
      isDismissed?: true;
    }
  | { readonly spoken: Spoken; readonly positionSeconds: number; isDismissed?: true };
interface Continued {
  readonly from: Origin;
  heardSeconds: number;
}

/** Whether a move in the same item is worth a notice. */
const isFar = (from: number, to: number) => Math.abs(from - to) >= NOTICEABLE_SECONDS;

const isFarFrom = (origin: Origin, spoken: Spoken, positionSeconds: number) =>
  "spoken" in origin &&
  (!isSameItem(mediaOf(origin.spoken), mediaOf(spoken)) ||
    isFar(origin.positionSeconds, positionSeconds));

/** The account, if it is the one that is signed in. */
const signedInTo = (
  forAccount: SourceDetails | undefined,
  from: Pick<MusicOnDeviceService, "connection"> | undefined,
) => {
  const signedIn = from?.connection.getState().source;
  return forAccount && signedIn && isSameAccount(forAccount, signedIn) ? forAccount : undefined;
};

/** Something that another device played, and when by this device's clock. */
interface QueueCandidate {
  readonly at: number;
  readonly queue: SharedQueue;
}
type Candidate =
  | QueueCandidate
  | {
      readonly at: number;
      /** Missing while the library doesn't have it. */
      readonly spoken: Spoken | undefined;
      readonly progress: SpokenItem & Progress;
    };

type AccountChange = Stream.Success<ReturnType<typeof accountChangesOf>>;

/** Plays the Queue, a Book, an Episode or another list, and keeps the Queue and every Place. docs/listening.md */
export const startListening = Effect.fnUntraced(function* (
  resolve: PlaybackPlan["resolve"],
  upNext?: Pick<Effect.Success<ReturnType<typeof startUpNext>>, "state" | "edit">,
  sharing?: QueueSharing,
  /** What is wrong with where an item comes from, if anything is. */
  askSource: (item: PlaybackItem) => Effect.Effect<PlayerFailure | undefined> = () =>
    Effect.undefined,
  /** Whether an item plays from this device. Undefined where nothing can be Downloaded. */
  isOnDevice: (item: PlaybackItem) => Effect.Effect<boolean | undefined> = () => Effect.undefined,
) {
  const scope = yield* Effect.scope;
  const player = yield* Player;
  const lastListening = Option.getOrUndefined(yield* Effect.serviceOption(LastListening));
  const device = Option.getOrUndefined(yield* Effect.serviceOption(MusicOnDevice));
  const kept = device && (yield* openKeptQueue(device.storage));
  const shared =
    device &&
    sharing &&
    (yield* startSharedQueue(sharing, device.connection, device.deviceName, {
      get: () => queueSharing,
      setUnsent: (isUnsent) => {
        if ((queueSharing.isUnsent === true) === isUnsent) return;
        const { isUnsent: _before, ...known } = queueSharing;
        queueSharing = isUnsent ? { ...known, isUnsent } : known;
      },
      onSaved: Effect.suspend(() => noteShared),
      onSettled: Effect.suspend(() => keepSharing),
    }));
  const spokenDevice = Option.getOrUndefined(yield* Effect.serviceOption(SpokenOnDevice));
  const places = spokenDevice && (yield* openSpokenPlaces(spokenDevice.storage));
  /** Gets ready to play, until a pause or another list. */
  const starting = yield* FiberHandle.make<void, PlayerFailure>();
  const sleepCountdown = yield* FiberHandle.make<void, never>();
  /** Looks for the Queue, and the Book or the Episode, that an earlier run kept. */
  const finding = yield* FiberHandle.make<void, never>();
  /** Asks the servers what was played last on any device. */
  const asking = yield* FiberHandle.make<void, never>();
  const initial = yield* player.snapshot;
  const store = createStore<ListeningState>(() => ({
    player: initial,
    sleepTimer: undefined,
    sleepTimeLeft: undefined,
    queue: undefined,
    shuffled: false,
    repeat: "off",
    recentQueues: [],
    book: undefined,
    episode: undefined,
    parked: [],
    offers: noOffers,
    bookPlaces: new Map(),
    recoverable: new Map(),
    showSpeeds: new Map(),
    showsWithoutAutoPlay: new Set(),
    isLooking: false,
    isChecking: false,
    playbackFailure: undefined,
  }));

  /** The Queue's items, or the current Book or Episode. Undefined while the player has a list that is neither. */
  let items: ReadonlyArray<PlaybackItem> | undefined;
  /** Whether the player has them already. Until then, their Place is only in the state. */
  let isLoaded = false;
  let unshuffled: QueueOrder["unshuffled"];
  /** The item that is heard with a gain from before a change. */
  let outdated: PlaybackItem | undefined;
  let owner: SourceDetails | undefined;
  let account: SourceDetails | undefined;
  /**
   * The Queue that is still kept as the device's own while it isn't the current one: because a Book or an
   * Episode is, or because it is another account's.
   */
  let heldBack: KeptQueue | undefined;
  /** Whether what an earlier run kept was looked for. */
  let soughtQueue = false;
  let soughtSpoken = false;
  let spokenOwner: SourceDetails | undefined;
  /** The server revision read for this start, until something is heard. */
  let spokenStart:
    | {
        readonly known: Pick<SpokenPlace, "serverTime" | "serverPlace">;
        readonly before: SpokenPlace["serverTime"];
      }
    | undefined;
  /**
   * Where the listener left the current Book or Episode and where it goes on, until something is heard. Its Place
   * stays as it was until then, so that failed tries don't move it.
   */
  let unheard: { readonly from: number; readonly to: number } | undefined;
  /** Where the listener was before a jump, and how long they listened since. */
  let wayBack: { readonly from: number; heardSeconds: number } | undefined;
  let pass: TrackListening | undefined;
  /** When the Queue was last heard. */
  let queueLeftAt: number | undefined;
  /** Set while the Queue has changes from when it wasn't playing. It isn't shared until it plays. */
  let queueChange: QueueChange | undefined;
  /** What is known of the Queue that the server has. */
  let queueSharing: QueueSharingState = {};
  /** When the listener last heard or moved in the Queue in this run. Resuming soon after that is instant. */
  let queueUsedAt: number | undefined;
  /** Set while what is current was only taken over from another device, and not heard here yet. */
  let unheardHere: { readonly at: number; readonly progress?: SpokenItem & Progress } | undefined;
  /** What the servers said last. */
  let elsewhere: Elsewhere = {};
  /** Set while the library doesn't have what was played last. Says whether that is still wanted. */
  let stillWantsMissing: (() => boolean) | undefined;
  /** When all servers last answered at once. */
  let answeredAt: number | undefined;
  /** Whether anything was heard since the app opened. */
  let hasPlayed = false;
  /** How far the clock of the server with Books and Shows is ahead, as its last answer said. */
  let spokenClockAhead = 0;
  /** What other devices left before something was heard here, by when the server had it. */
  let outdone: ReadonlyMap<string, number> = new Map();
  /** Whether the current Book or Episode was heard since its Place was last kept. */
  let wasHeard = false;
  /** Where the listener went in what is paused, while its Place here and that on the server are unsettled. */
  let sought:
    | { readonly item: SpokenItem; readonly to: number; readonly serverTime: number | null }
    | undefined;
  /** Where this device was before it went on from another one's Place, and how much was heard since. */
  let continued: Continued | undefined;
  let previous = initial;
  /** Whether something was meant to be heard when the player gave up. */
  let wasCutOff = false;
  /** The Tracks that were broken since anything was heard, by the causes of their notices. */
  let brokenInARow: ReadonlyArray<NoticeCause> = [];
  /** What `brokenInARow` was before this Track was heard, in case it breaks later on. */
  let brokenBefore:
    | { readonly cause: string; readonly inARow: ReadonlyArray<NoticeCause> }
    | undefined;
  /** After a choice by the listener. */
  function countBrokenAnew() {
    brokenInARow = [];
    brokenBefore = undefined;
  }
  /** What was said to be broken and hasn't been heard since. */
  const toldBroken = new Set<NoticeCause>();
  /** What was last given to storage. */
  let lastKept: KeptQueue | undefined;

  /** The finished Episodes that are only in Up Next because they couldn't be taken out. */
  const stuckInUpNext = new Set<string>();

  /** The Tracks that the server no longer has, while one of them still plays. */
  let leavingTracks: ReadonlySet<string> = new Set();
  /** The Book or the Episode that still plays although the server no longer has it. */
  let leavingSpoken: SpokenItem | undefined;

  /** Whether an Episode has ended and the next one is about to play. */
  let isCarryingOn = false;

  /** Whose music this is, also while that account has to sign in again. */
  const musicAccount = () => device && accountOf(device.connection.getState());

  const isWaiting = () => items !== undefined && !isLoaded;
  const showPlayer = (change: Partial<PlayerSnapshot>) =>
    store.setState((state) => ({ player: { ...state.player, ...change } }));

  const fail = (error: PlayerFailure) => store.setState({ playbackFailure: error });

  /**
   * After a command that nobody waits for. The player also reports what made it stop, and by then it can
   * be known that the item isn't Downloaded.
   */
  const failCommand = (error: PlayerFailure) => {
    const { player: now, playbackFailure } = store.getState();
    const isKnown =
      now.status === "failed" &&
      playbackFailure?.reason === "not-downloaded" &&
      isOutOfReach(error);
    if (!isKnown) fail(error);
  };

  /** For what goes on by itself, so that no command fails. */
  const failLater = (error: PlayerFailure) =>
    Effect.andThen(
      logProblem("player.carry-on", { error }),
      Effect.sync(() => failCommand(error)),
    );
  const invalidPosition = Effect.fail(new PlayerFailure({ reason: "invalid-position" }));
  const cancelSleepEnd = Effect.suspend(() => {
    const { sleepTimer } = store.getState();
    return sleepTimer && sleepTimer.kind !== "time"
      ? Effect.ignore(player.setSleepTimer(undefined))
      : Effect.void;
  });
  const here = Effect.suspend(() =>
    isWaiting() ? Effect.succeed(store.getState().player) : player.snapshot,
  );
  function toKeep(): KeptQueue | undefined {
    const { queue, repeat, player: now } = store.getState();
    if (!owner || !queue) return undefined;
    const { index, positionSeconds } = now;
    // Once it has ended, it would start over.
    return {
      owner,
      tracks: queue,
      unshuffled,
      repeat,
      place: now.status === "ended" ? beginning : { index, positionSeconds },
      ...(now.status === "ended" ? { ended: true } : pass && { listening: pass }),
      ...(queueLeftAt === undefined ? {} : { leftAt: queueLeftAt }),
      ...(queueChange && { changed: queueChange }),
    };
  }

  function reportWaiting(forAccount: SourceDetails) {
    if (!places || !spokenDevice?.reportPending) return;
    const { positions, dismissals } = places.waiting(forAccount);
    spokenDevice.reportPending(forAccount, "positions", positions);
    spokenDevice.reportPending(forAccount, "dismissals", dismissals);
  }

  /** Shows the Places of an account that is signed in, or only those of the kind that changed. */
  function showPlaces(forAccount: SourceDetails, kind?: SpokenItem["kind"]) {
    if (!places || !spokenOwner || !isSameAccount(forAccount, spokenOwner)) return;
    reportWaiting(spokenOwner);
    if (kind !== "episode") store.setState({ bookPlaces: places.of(spokenOwner, "book") });
    if (kind !== "book") spokenDevice.library.shows.followPlaces(places.of(spokenOwner, "episode"));
    showRecoverable();
    showParked();
  }
  function showRecoverable() {
    const { recoverable: before } = store.getState();
    const now = new Map(
      (spokenOwner ? (places?.ofAccount(spokenOwner) ?? []) : []).flatMap((place) => {
        const server = place.unsettled;
        const key = progressId(place.item);
        if (!server) return [];
        const last = before.get(key);
        // An unchanged one stays the same, so that screens can compare it.
        return last && isSamePlaceIn(last.device, place) && isSamePlaceIn(last.server, server)
          ? [[key, last]]
          : [[key, { device: place, server }]];
      }),
    );
    if (now.size !== before.size || Array.from(now).some(([key, one]) => before.get(key) !== one))
      store.setState({ recoverable: now });
  }
  const progressSync =
    spokenDevice && places && (yield* startSpokenProgress(spokenDevice, places, showPlaces));
  const placeFor = (item: SpokenItem) => spokenOwner && places?.get(spokenOwner, item);

  /** The listener's own Queue while it isn't the current one. */
  const parkedQueue = () =>
    heldBack && account && isSameAccount(heldBack.owner, account) ? heldBack : undefined;

  /** What is Parked of one Medium. A Book or an Episode that is finished or Dismissed isn't. */
  function parkedOf(medium: Medium): Parked | undefined {
    if (medium === "music") {
      const queue = parkedQueue();
      const track = queue?.tracks[queue.place.index];
      return queue && track && { medium, track, positionSeconds: queue.place.positionSeconds };
    }
    const spoken = spokenOwner && places?.last(spokenOwner, medium);
    const place = spoken && placeFor(mediaOf(spoken));
    // It was damaged, so where this goes on is not known.
    if (!place) return undefined;
    const progress = serverProgress(mediaOf(spoken));
    const { positionSeconds, finished } = goesOnFrom(spoken, place, progress);
    if (finished || isDismissed(place, progress, spokenClockAhead)) return undefined;
    return spokenAt(spoken, positionSeconds);
  }

  /** What is Parked while a Medium is current. */
  function parkedBeside(current: Medium | undefined): ReadonlyArray<Parked> {
    const latest = new Set([...(places?.latest() ?? []), ...mediums]);
    const parked = Array.from(latest).flatMap((medium) =>
      medium === current ? [] : (parkedOf(medium) ?? []),
    );
    return unlessSame(store.getState().parked, parked);
  }
  function showParked() {
    const { queue, parked: before } = store.getState();
    const spoken = currentSpoken(store.getState());
    const parked = parkedBeside(spoken ? mediumOf(spoken) : queue && "music");
    if (parked !== before) store.setState({ parked });
    showOffers();
  }

  /** Something that comes after what ended, at its Place. */
  function offerNext(spoken: Spoken): Offer | undefined {
    const item = mediaOf(spoken);
    const [place, progress] = [placeFor(item), serverProgress(item)];
    // An Episode would also have played by itself.
    if (!isEpisode(spoken) && isDismissed(place, progress, spokenClockAhead)) return undefined;
    const { positionSeconds } = goesOnFrom(spoken, place, progress);
    return { ...spokenAt(spoken, positionSeconds), isNext: true };
  }
  function nextAfter({ book, episode }: ListeningState): Offer | undefined {
    if (episode) {
      const next = episodeAfter(episode);
      return next && offerNext(next);
    }
    const books = spokenDevice?.library.books;
    const found =
      book &&
      books?.nextInSeries(books.book(book.id) ?? book, (other) => {
        const item = mediaOf(other);
        return goesOnFrom(other, placeFor(item), serverProgress(item)).finished;
      });
    const next = found && offerNext(found.book);
    return next && { ...next, series: found.series };
  }
  /** Works out again what to carry on with. Nothing plays by itself from there. */
  function showOffers() {
    const state = store.getState();
    const { offers: before, parked, player: now } = state;
    const hasEnded = now.status === "ended" && currentItem(state) !== undefined;
    if (!hasEnded || isCarryingOn) {
      if (before.length > 0) store.setState({ offers: noOffers });
      return;
    }
    const next = nextAfter(state);
    const offers = unlessSame(before, next ? [next, ...parked] : parked);
    if (offers !== before) store.setState({ offers });
  }
  function followUpNext() {
    // One that has left and is lined up again is to be heard again.
    for (const id of stuckInUpNext) if (!isLinedUp(id)) stuckInUpNext.delete(id);
    showOffers();
  }
  function shareQueue(state: ListeningState) {
    const { queue: tracks, player: now } = state;
    // One that has ended starts over.
    const { index, positionSeconds } = now.status === "ended" ? beginning : now;
    const isShared = isPlaying(state) && !queueChange;
    shared?.follow(
      owner &&
        tracks && {
          owner,
          tracks,
          index,
          positionSeconds,
          isPlaying: isShared,
          leftAt: queueLeftAt,
        },
    );
  }
  // Before anyone else can hear of a change.
  yield* Effect.acquireRelease(
    Effect.sync(() => [
      store.subscribe(showOffers),
      store.subscribe(shareQueue),
      upNext?.state.subscribe(followUpNext),
    ]),
    (stops) =>
      Effect.sync(() => {
        for (const stop of stops) stop?.();
      }),
  );

  /** What the library has of it, which is newer than what was kept. */
  function findSpoken({ kind, id }: SpokenItem): Spoken | undefined {
    if (kind === "book") return spokenDevice?.library.books.book(id);
    return spokenDevice?.library.shows.episode(id);
  }
  const serverProgress = ({ kind, id }: SpokenItem) =>
    spokenDevice?.library[kind === "book" ? "books" : "shows"].progress(id);

  /** Notes something about a Book or an Episode. A new Place goes to the server, and needs its length. */
  const goesOnFrom = (
    spoken: Pick<Spoken, "durationSeconds">,
    place: SpokenPlace | undefined,
    progress: Progress | undefined,
  ) => whereItGoesOn(spoken, place, progress, spokenClockAhead);

  function putPlace(
    item: SpokenMedia,
    change: Partial<SpokenPlace>,
    {
      durationSeconds,
      isPlayed = false,
      isSilent = false,
    }: {
      durationSeconds?: number;
      isPlayed?: boolean;
      /** It plays on here without being the latest, which settles nothing. */
      isSilent?: boolean;
    } = {},
  ) {
    if (!places || !spokenOwner) return;
    const { dismissed, unsettled, ...last }: Partial<SpokenPlace> = placeFor(item) ?? {};
    const isSettled = change.positionSeconds !== undefined && !isSilent;
    places.put(spokenOwner, {
      positionSeconds: 0,
      finished: false,
      leftAt: 0,
      ...last,
      // Playing it brings it back.
      ...(dismissed && !isPlayed ? { dismissed } : {}),
      // What the listener does now is later than both.
      ...(unsettled && (isSettled ? serverSaid(unsettled) : { unsettled })),
      ...change,
      item,
      ...(progressSync && durationSeconds !== undefined
        ? { pending: { ...last.pending, durationSeconds } }
        : {}),
    });
    showPlaces(spokenOwner, item.kind);
  }

  const isLinedUp = (episodeId: string) =>
    upNext?.state.getState()?.some(({ id }) => id === episodeId) ?? false;
  /** Takes a finished Episode out of Up Next, without making anyone wait. */
  const leaveUpNext = ({ kind, id }: SpokenItem) =>
    Effect.suspend(() => {
      if (kind !== "episode" || !upNext || !isLinedUp(id)) return Effect.void;
      // Perhaps there is room again for those that couldn't leave before.
      const leaving = Effect.forEach(
        new Set([...stuckInUpNext, id]),
        (episodeId) =>
          Effect.map(upNext.edit({ kind: "remove", episodeId }), (hasLeft) => {
            if (!hasLeft) stuckInUpNext.add(episodeId);
          }),
        { discard: true },
      );
      return Effect.asVoid(Effect.forkIn(leaving, scope, { startImmediately: true }));
    });

  /** What follows an Episode by itself, one after the other. docs/listening.md#when-something-ends */
  function* episodesAfter(ended: EpisodeInShow) {
    const shows = spokenDevice?.library.shows;
    const passed = new Set([ended.id]);
    for (const { id } of upNext?.state.getState() ?? []) {
      if (passed.has(id) || stuckInUpNext.has(id)) continue;
      // The library may not have it yet, or not any more.
      const episode = shows?.episode(id);
      if (!episode) continue;
      passed.add(id);
      ended = episode;
      yield episode;
    }
    while (!store.getState().showsWithoutAutoPlay.has(ended.showId)) {
      const next = shows?.nextInShow(shows.episode(ended.id) ?? ended);
      if (!next) return;
      ended = next;
      // It can have been lined up too.
      if (passed.has(next.id)) continue;
      passed.add(next.id);
      yield next;
    }
  }
  function episodeAfter(ended: EpisodeInShow): EpisodeInShow | undefined {
    for (const next of episodesAfter(ended)) return next;
    return undefined;
  }

  /** Saves the Places in Books and Episodes, without making anyone wait. */
  const savePlaces = Effect.suspend(() => {
    if (!places) return Effect.void;
    const saving = places.save.pipe(
      Effect.catch((error) => logProblem("spoken-places.save", { error })),
      Effect.andThen(progressSync?.signal ?? Effect.void),
    );
    return Effect.asVoid(Effect.forkIn(saving, scope, { startImmediately: true }));
  });

  /** Saves the Place in the current Book or Episode if it has changed enough. */
  const keepSpoken = (afterSeek = false) =>
    Effect.gen(function* () {
      const { player: now } = store.getState();
      const spoken = currentSpoken(store.getState());
      if (!spoken) return;
      const { durationSeconds } = spoken;
      const last = placeFor(mediaOf(spoken));
      const slept = now.sleepPaused === true;
      const finished =
        !slept && (now.status === "ended" || isAtEnd(durationSeconds, now.positionSeconds));
      const hasStopped = wasHeard;
      wasHeard = isPlaying({ player: now });
      // Only playing on settles it. Until then, the Place that was heard here stays.
      if (last?.unsettled && !wasHeard && !hasStopped && !finished) return;
      const positionSeconds = finished ? durationSeconds : now.positionSeconds;
      const isAt = (place: number) => Math.abs(place - positionSeconds) <= LANDING_SECONDS;
      if (
        unheard &&
        !slept &&
        (!finished || (last?.slept && now.status !== "ended")) &&
        (isAt(unheard.from) || isAt(unheard.to))
      )
        return;
      unheard = undefined;
      const moved = Math.abs(positionSeconds - (last?.positionSeconds ?? 0));
      const isProgress = isPlaying({ player: now }) && !afterSeek;
      if (
        last?.finished === finished &&
        (last.slept === true) === slept &&
        (isProgress ? moved < SAVE_EVERY_SECONDS : moved === 0)
      )
        return;
      const known = spokenStart?.before === last?.serverTime ? spokenStart?.known : undefined;
      spokenStart = undefined;
      const isSilent = progressSync?.isSilent(mediaOf(spoken)) === true;
      putPlace(
        mediaOf(spoken),
        {
          positionSeconds,
          finished,
          slept,
          leftAt: yield* Clock.currentTimeMillis,
          ...known,
        },
        { isPlayed: true, isSilent, ...(isSilent ? {} : { durationSeconds }) },
      );
      yield* savePlaces;
    });

  /** Without what plays although the server no longer has it. It isn't to be found again later. */
  const withoutLeaving = (queue: KeptQueue): KeptQueue =>
    leavingTracks.size === 0
      ? queue
      : (queueWithout(queue, leavingTracks) ?? { ...emptyQueue, owner: queue.owner });

  /** The Queue as it goes to storage. */
  const toSave = (queue: KeptQueue): KeptQueue => {
    const rest = withoutLeaving(queue);
    return account && isSameAccount(rest.owner, account)
      ? { ...rest, sharing: queueSharing }
      : rest;
  };

  const save = (next: KeptQueue) =>
    Effect.suspend(() => {
      if (!kept) return Effect.void;
      lastKept = next;
      const saving = Effect.catch(kept.save(toSave(next)), (error) => {
        // So that the next change is saved, however small it is.
        if (lastKept === next) lastKept = undefined;
        return logProblem("queue.save", { error });
      });
      return Effect.asVoid(Effect.forkIn(saving, scope, { startImmediately: true }));
    });

  /** The server has what was heard here. The next save of the Queue keeps that too. */
  const noteShared = Effect.map(Clock.currentTimeMillis, (at) => {
    queueSharing = { ...queueSharing, at };
  });

  /** Saves only what is known of the shared Queue, so that another run doesn't compare again. */
  const keepSharing = Effect.suspend(() => {
    const queue = toKeep() ?? parkedQueue();
    return queue ? save(queue) : Effect.void;
  });

  /** Saves the Queue, or the Place in the current Book or Episode, if enough has changed. Nobody waits for it. */
  const keep = (afterSeek = false) =>
    Effect.suspend(() => {
      if (currentSpoken(store.getState())) {
        // Its last save failed.
        const retry = heldBack && !lastKept ? save(heldBack) : Effect.void;
        return Effect.andThen(retry, keepSpoken(afterSeek));
      }
      const next = toKeep();
      if (!next) return Effect.void;
      if (
        lastKept?.tracks === next.tracks &&
        lastKept.repeat === next.repeat &&
        lastKept.ended === next.ended &&
        lastKept.changed === next.changed &&
        lastKept.place.index === next.place.index
      ) {
        const moved = Math.abs(next.place.positionSeconds - lastKept.place.positionSeconds);
        const isProgress = isPlaying(store.getState()) && !afterSeek;
        const oldListening = lastKept.listening;
        const heard = next.listening;
        const listened = Math.abs((heard?.seconds ?? 0) - (oldListening?.seconds ?? 0));
        if (
          heard?.playedAt === oldListening?.playedAt &&
          (isProgress
            ? Math.max(moved, listened) < SAVE_EVERY_SECONDS
            : moved === 0 && listened === 0)
        )
          return Effect.void;
      }
      return save(next);
    });

  /** Shows other Tracks as the Queue. One of them can keep the item that the player has. */
  function show({ tracks, index, unshuffled: numbers }: QueueOrder, same?: PlaybackItem) {
    const replayGain = device?.settings.getState().replayGain ?? "automatic";
    outdated = undefined;
    const gains = queueGainsDb(tracks, numbers !== undefined, replayGain);
    items = tracks.map((track, at) => {
      const gain = gains[at] ?? 0;
      if (at === index && same) {
        outdated = same.gainDb === gain ? undefined : same;
        return same;
      }
      const cover = track.coverId === undefined ? undefined : device?.covers.shown(track.coverId);
      return toMusicItem(track, gain, cover);
    });
    unshuffled = numbers;
    store.setState({ queue: tracks, shuffled: numbers !== undefined });
    return items;
  }

  /** Shows a Queue that the player doesn't have yet. */
  function choose(
    queue: QueueOrder,
    status: "paused" | "playing" | "ended",
    {
      positionSeconds = 0,
      repeat = store.getState().repeat,
    }: { readonly positionSeconds?: number; readonly repeat?: Repeat } = {},
  ) {
    const { index } = queue;
    const item = show(queue)[index];
    pass = undefined;
    unheardHere = undefined;
    isLoaded = false;
    store.setState({
      repeat,
      book: undefined,
      episode: undefined,
      parked: parkedBeside("music"),
      player: { ...idlePlayer, status, index, item, positionSeconds },
      playbackFailure: undefined,
    });
  }

  /** The speed that the listener chose for the Book or for the Episode's Show, or that of its Medium. */
  function speedOf(spoken: Spoken) {
    const settings = spokenDevice?.settings.getState();
    return isEpisode(spoken)
      ? (store.getState().showSpeeds.get(spoken.showId) ?? settings?.showSpeed ?? 1)
      : (placeFor(mediaOf(spoken))?.speed ?? settings?.bookSpeed ?? 1);
  }
  function skipsOf(spoken: Spoken): Pick<PlaybackItem, "skips"> {
    const settings = spokenDevice?.settings.getState();
    if (!settings) return {};
    const [backSeconds, forwardSeconds] = isEpisode(spoken)
      ? [settings.showBackSeconds, settings.showForwardSeconds]
      : [settings.bookBackSeconds, settings.bookForwardSeconds];
    return { skips: { backSeconds, forwardSeconds } };
  }

  function spokenItemOf(spoken: Spoken, speed: number) {
    const coverId = coverIdOf(spoken);
    const address = coverId && spokenDevice?.library.books.covers.shown(coverId);
    const cover = address ? { cover: Redacted.make(address) } : {};
    const how = { speed, ...skipsOf(spoken) };
    return isEpisode(spoken) ? toEpisodeItem(spoken, how, cover) : toBookItem(spoken, how, cover);
  }

  /** Shows a Book or an Episode that the player doesn't have yet. */
  function chooseSpoken(
    spoken: Spoken,
    status: "paused" | "playing" | "ended",
    positionSeconds: number,
  ) {
    const speed = speedOf(spoken);
    const item = spokenItemOf(spoken, speed);
    items = [item];
    pass = undefined;
    unheardHere = undefined;
    wasHeard = false;
    sought = undefined;
    outdated = undefined;
    unshuffled = undefined;
    queueChange = undefined;
    isLoaded = false;
    store.setState({
      queue: undefined,
      shuffled: false,
      repeat: "off",
      book: isEpisode(spoken) ? undefined : spoken,
      episode: isEpisode(spoken) ? spoken : undefined,
      parked: parkedBeside(mediumOf(spoken)),
      player: { ...idlePlayer, status, index: 0, item, positionSeconds, speed },
      playbackFailure: undefined,
    });
  }

  /** Hands the Queue to the player at its Place. */
  const loadQueue = Effect.suspend(() => {
    const { queue = [], repeat, player: now } = store.getState();
    const { index, positionSeconds } = now;
    const list = show({ tracks: queue, index, unshuffled });
    isLoaded = true;
    previous = { ...idlePlayer, index, positionSeconds, item: list[index] };
    return together(
      player.setRepeat(repeat),
      player.prepare({ items: list, start: { index, positionSeconds }, resolve }),
    );
  });

  /** Parks the Book or the Episode that a restart would still find as the current one. */
  const makeMusicCurrent = Effect.suspend(() => {
    const [latest = "music"] = places?.latest() ?? [];
    if (latest === "music") return Effect.void;
    places?.leaveCurrent();
    return savePlaces;
  });

  /** Notes what the server had when the listener began to change a Queue that isn't playing. */
  const noteChange = Effect.gen(function* () {
    const noted: QueueChange = { at: yield* Clock.currentTimeMillis };
    if (!shared) return noted;
    const compare = Effect.gen(function* () {
      const found = yield* shared.latest;
      const changed = { ...noted, serverSavedAt: found?.savedAt ?? null };
      if (queueChange === noted) {
        queueChange = changed;
        yield* keep();
      } else if (heldBack?.changed === noted) {
        heldBack = { ...heldBack, changed };
        yield* save(heldBack);
      }
    });
    // Nobody waits for it. Without an answer, the time of the change has to do.
    yield* Effect.forkIn(Effect.ignore(compare), scope);
    return noted;
  });
  /** Runs before the Queue changes. Only the first change since it played counts. */
  const noteQueueChange = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    if (!queueChange && !isPlaying({ player: now })) queueChange = yield* noteChange;
  });

  /** The Queue as it is now is the one that plays, and the other devices can have it. */
  function settleChange() {
    if (!queueChange) return;
    queueChange = undefined;
    shareQueue(store.getState());
  }

  /** Shows that Play waits for an answer. Nothing is heard until then. */
  const checking = <A>(work: Effect.Effect<A>) =>
    Effect.suspend(() => {
      store.setState({ isChecking: true });
      return Effect.ensuring(
        work,
        Effect.sync(() => store.setState({ isChecking: false })),
      );
    });

  /** The Queue that the server has, or nothing if it doesn't say within a second. */
  const readSharedQueue = Effect.suspend(() => {
    if (!shared || !signedInTo(owner, device)) return Effect.undefined;
    return shared.latest.pipe(
      Effect.tap((queue) =>
        Effect.sync(() => {
          elsewhere = { ...elsewhere, queue: queue ?? null };
        }),
      ),
      Effect.timeoutOption("1 second"),
      Effect.orElseSucceed(Option.none),
      Effect.map(Option.getOrUndefined),
    );
  });

  /**
   * A Queue that was changed while it wasn't playing gives way if another device has played since.
   * docs/listening.md#the-shared-queue
   */
  const giveWayTo = Effect.fnUntraced(function* (found: SharedQueue | undefined) {
    // The listener may have chosen a Track of this Queue in the meantime.
    if (!queueChange) return;
    const { at, serverSavedAt = at } = queueChange;
    const isNewer =
      found !== undefined &&
      shared?.isOwnName(found.device) === false &&
      (serverSavedAt === null || found.savedAt > serverSavedAt);
    const track = found?.tracks[found.index];
    if (!isNewer || !track) return settleChange();
    const { tracks, index, positionSeconds, savedAt } = found;
    queueSharing = { ...queueSharing, seen: savedAt };
    // A pause can come at any moment, and then neither Queue may be lost.
    yield* Effect.uninterruptible(
      putInPlace({ tracks, index, unshuffled: undefined }, "playing", {
        positionSeconds: Math.min(positionSeconds, track.durationSeconds),
        undoTo: "playing",
      }),
    );
  });

  /** What the listener can change while the servers are asked. An answer is only used if they didn't. */
  function markPlace() {
    const { queue, book, episode, player: now } = store.getState();
    const before = [queue, book, episode, now.index, now.positionSeconds, account, spokenOwner];
    return () => {
      const { queue: tracks, book: one, episode: other, player: then } = store.getState();
      const after = [tracks, one, other, then.index, then.positionSeconds, account, spokenOwner];
      return before.every((value, at) => value === after[at]);
    };
  }

  /** Before the Queue plays: goes on from a newer Place that another device left, if there is one. */
  const checkQueue = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    if (!queueChange && queueUsedAt !== undefined && now - queueUsedAt < CHECK_AFTER_MILLIS) return;
    const isUnchanged = markPlace();
    const found = yield* checking(readSharedQueue);
    if (queueChange) return yield* giveWayTo(found);
    if (!found || !isUnchanged()) return;
    const newer = yield* queueFrom(found);
    if (newer) yield* continueQueue(newer);
  });

  /** Plays the Queue from its Place. It may change while this waits for the cover. */
  const playQueue: Effect.Effect<void, PlayerFailure> = Effect.gen(function* () {
    if (!store.getState().queue) return;
    showPlayer({ status: "playing" });
    const { queue: tracks, player: before } = store.getState();
    if (!tracks) return;
    yield* makeMusicCurrent;
    yield* awaitCover(device?.covers, tracks[before.index]?.coverId);
    // Playing doesn't wait for the list to load. A browser wants to hear soon after the tap, and the
    // player shows "Reconnecting…" by itself.
    yield* together(loadQueue, player.play);
  });

  /** Hands the current Book or Episode to the player at its Place. */
  const loadSpoken = Effect.suspend(() => {
    const { player: now } = store.getState();
    const spoken = currentSpoken(store.getState());
    if (!spoken) return Effect.void;
    const { positionSeconds, speed } = now;
    const item = spokenItemOf(spoken, speed);
    items = [item];
    isLoaded = true;
    previous = { ...idlePlayer, index: 0, positionSeconds, item };
    showPlayer({ item });
    return together(
      player.setRepeat("off"),
      player.prepare({ items, start: { index: 0, positionSeconds }, resolve }),
    );
  });

  const playLoadedSpoken = Effect.gen(function* () {
    const spoken = currentSpoken(store.getState());
    yield* awaitCover(spokenDevice?.library.books.covers, spoken && coverIdOf(spoken));
    yield* together(loadSpoken, player.play);
  });

  /** Where a Book or an Episode resumes that was left there, a little before it. */
  const resumesAt = Effect.fnUntraced(function* (
    item: SpokenItem,
    from: number,
    isElsewhere: boolean,
  ) {
    const place = placeFor(item);
    const leftAt = place?.leftAt ?? 0;
    const away = (yield* Clock.currentTimeMillis) - leftAt;
    const back = spokenDevice?.settings.getState().goBackOnResume
      ? secondsBack(away, isElsewhere || place?.slept === true)
      : 0;
    return Math.max(0, from - back);
  });

  /** Plays a Book or an Episode that the player doesn't have, from its Place. */
  const startSpoken = Effect.fnUntraced(function* (
    spoken: Spoken,
    known?: Option.Option<Progress | undefined>,
    /** The listener chose this Place, whatever the server has. */
    chosen: number | undefined = sought && isSameItem(sought.item, mediaOf(spoken))
      ? sought.to
      : undefined,
  ) {
    const item = mediaOf(spoken);
    const read = known ?? (yield* readProgressOf(item));
    const place = placeFor(item);
    const seen = unheardHere?.progress;
    const progress = Option.getOrElse(read, () =>
      seen && isSameItem(seen, item) ? seen : serverProgress(item),
    );
    const {
      positionSeconds: from,
      isElsewhere,
      finished,
    } = chosen === undefined
      ? goesOnFrom(spoken, place, progress)
      : { positionSeconds: chosen, isElsewhere: false, finished: false };
    const to = yield* resumesAt(item, from, isElsewhere);
    const origin = isElsewhere && !finished ? spokenOrigin(spoken) : undefined;
    yield* progressSync?.claim(item) ?? Effect.void;
    chooseSpoken(spoken, "playing", to);
    unheard = { from, to };
    const wasKnown = Option.isNone(read) && typeof place?.serverTime === "number";
    spokenStart = {
      before: place?.serverTime,
      known: wasKnown ? {} : knownOf(progress, read),
    };
    if (spokenOwner) places?.setCurrent(spokenOwner, spoken);
    if (!place) putPlace(item, { positionSeconds: from, finished });
    yield* savePlaces;
    if (origin) yield* tellContinued(origin, isFarFrom(origin, spoken, from));
    yield* playLoadedSpoken;
  });

  const noteSpokenClock = Effect.map(progressSync?.clockAhead ?? Effect.undefined, (ahead = 0) => {
    spokenClockAhead = ahead;
  });
  const readProgressOf = (item: SpokenMedia) =>
    progressSync
      ? progressSync
          .read(item)
          .pipe(
            Effect.tap(noteSpokenClock),
            Effect.timeoutOption("1 second"),
            Effect.orElseSucceed(Option.none),
          )
      : Effect.succeedNone;

  const forgetWayBack = Effect.suspend(() => {
    if (!wayBack) return Effect.void;
    wayBack = undefined;
    return spokenDevice?.notices.clear("jumped") ?? Effect.void;
  });

  const notices = spokenDevice?.notices ?? device?.notices;
  /** The listener goes on from here, or from something else. */
  const forgetContinued = Effect.suspend(() => {
    if (!continued) return Effect.void;
    continued = undefined;
    return notices?.clear("continued") ?? Effect.void;
  });

  /** Keeps the exact Place in the current Book or Episode, before something else takes over. */
  const leaveSpoken = Effect.gen(function* () {
    yield* forgetWayBack;
    yield* forgetContinued;
    yield* keepSpoken(true);
  });

  /** The same, and Parks it, so that after a restart the Queue is the current one. */
  const leaveSpokenForMusic = Effect.gen(function* () {
    yield* leaveSpoken;
    spokenStart = undefined;
    yield* makeMusicCurrent;
  });

  /** Asks the player where it is, unless it still talks about the list before. */
  const refreshPlace = Effect.gen(function* () {
    if (!isLoaded) return;
    const now = yield* player.snapshot;
    if (now.item && now.item === items?.[now.index]) store.setState({ player: now });
  });

  const drop = Effect.gen(function* () {
    yield* FiberHandle.clear(starting);
    yield* forgetContinued;
    yield* cancelSleepEnd;
    items = [];
    pass = undefined;
    queueLeftAt = undefined;
    queueUsedAt = undefined;
    unheardHere = undefined;
    queueChange = undefined;
    isLoaded = false;
    unshuffled = undefined;
    store.setState({
      queue: undefined,
      shuffled: false,
      repeat: "off",
      book: undefined,
      episode: undefined,
      parked: parkedBeside(undefined),
      player: idlePlayer,
      playbackFailure: undefined,
    });
    yield* Effect.ignore(player.pause);
  });

  /** Leaves no Queue, also after a restart. */
  const empty = Effect.gen(function* () {
    yield* drop;
    if (!owner) return;
    yield* save({ ...emptyQueue, owner });
  });

  /** Another account's Recent Queues stay on the device unseen. */
  const showRecent = () =>
    store.setState({
      recentQueues:
        kept?.recent().filter((recent) => account && isSameAccount(recent.owner, account)) ?? [],
    });

  /** Makes the Queue a Recent Queue, before another one takes over. */
  const setAside = Effect.gen(function* () {
    const own = toKeep();
    const replaced = own ? withoutLeaving(own) : heldBack;
    heldBack = undefined;
    if (!replaced || replaced.tracks.length === 0) return undefined;
    return yield* kept?.setAside(replaced) ?? Effect.undefined;
  });

  /** Shows another Queue in place of the current one, which becomes a Recent Queue. */
  const putInPlace = Effect.fnUntraced(function* (
    queue: QueueOrder,
    status: "paused" | "playing",
    {
      undoTo,
      broughtBack,
      positionSeconds = 0,
    }: {
      /** What an Undo makes the current one do again. Missing for an Undo, which can't be undone. */
      readonly undoTo?: "paused" | "playing" | undefined;
      readonly broughtBack?: RecentQueue | undefined;
      readonly positionSeconds?: number;
    },
  ) {
    // Nothing waits from here to the save, so that no other save comes in between.
    const replaced = yield* setAside;
    yield* leaveSpokenForMusic;
    owner = musicAccount();
    queueChange = undefined;
    choose(queue, status, { repeat: broughtBack?.repeat ?? "off", positionSeconds });
    pass = broughtBack?.listening;
    queueLeftAt = broughtBack?.leftAt;
    queueUsedAt = yield* Clock.currentTimeMillis;
    showRecent();
    // The same Tracks at the same Place are still another Queue.
    lastKept = undefined;
    yield* keep();
    if (!device) return;
    yield* device.notices.clear("queue-full");
    if (undoTo && replaced && owner && isSameAccount(replaced.owner, owner))
      yield* device.notices.show({ type: "queue-replaced", action: undo(replaced, undoTo) });
    else yield* device.notices.clear("queue-replaced");
  });

  /** Puts another Queue in place of the current one, and plays it. */
  const replaceQueue = Effect.fnUntraced(function* (
    queue: QueueOrder,
    /** The Recent Queue that it was. */
    broughtBack?: RecentQueue,
    /** For an Undo, which can't be undone, what the Queue was doing before. */
    undoTo?: "paused" | "playing",
  ) {
    const status = undoTo ?? "playing";
    yield* refreshPlace;
    if (broughtBack) {
      // It may have been brought back already, or the account may have changed.
      if (!store.getState().recentQueues.includes(broughtBack)) return;
      // First, so that it makes room for the current one.
      kept?.takeOut(broughtBack);
    }
    // While a Book or an Episode plays, the Queue doesn't.
    const before = store.getState().queue && isPlaying(store.getState()) ? "playing" : "paused";
    yield* putInPlace(queue, status, {
      undoTo: undoTo ? undefined : before,
      broughtBack,
      positionSeconds: broughtBack?.place.positionSeconds ?? 0,
    });
    if (status === "playing") return yield* start(playQueue);
    // At once, because the lock screen shows what the player has.
    yield* start(together(player.pause, loadQueue));
  });

  const tellUnreadable = device
    ? device.notices.show({ type: "recent-queues-unreadable" })
    : Effect.void;

  const bringBack = Effect.fnUntraced(function* (
    wanted: RecentQueue,
    undoTo?: "paused" | "playing",
  ) {
    if (!kept) return;
    const unavailable = new PlayerFailure({ reason: "unavailable" });
    // It can have lost some Tracks since the notice was shown.
    const recent = kept.recent().find(({ id }) => id === wanted.id) ?? wanted;
    const found = yield* kept.readTracks(recent).pipe(
      Effect.tapError(() => tellUnreadable),
      Effect.mapError(() => unavailable),
    );
    if (!found) {
      kept.takeOut(recent);
      showRecent();
      yield* tellUnreadable;
      yield* Effect.ignore(kept.save());
      return yield* unavailable;
    }
    yield* replaceQueue({ ...found, index: recent.place.index }, recent, undoTo);
  });

  /** As it was, so one that was paused stays paused. What it takes away becomes a Recent Queue. */
  const undo = (replaced: RecentQueue, status: "paused" | "playing"): Effect.Effect<void> =>
    Effect.catch(bringBack(replaced, status), failLater);

  /** What the last tap that gave another Queue was on: a list, or a Recent Queue. */
  let lastTap: { readonly on: unknown; readonly index?: number; readonly at: number } | undefined;
  const isSoon = Effect.map(
    Clock.currentTimeMillis,
    (now) => lastTap !== undefined && now - lastTap.at < DOUBLE_TAP_MILLIS,
  );
  /**
   * After a Recent Queue or a Parked Medium was tapped, something else is in its place, which a double tap
   * hits.
   */
  const isSecondTap = (on: "recent-queue" | "resume" | "dismiss") =>
    Effect.map(isSoon, (soon) => soon && lastTap?.on === on);
  const noteTap = (on: unknown, index?: number) =>
    Effect.map(Clock.currentTimeMillis, (at) => {
      lastTap = { on, at, ...(index === undefined ? {} : { index }) };
    });

  /** What to resume or Dismiss, unless the tap belongs to the one before. */
  const tapParked = Effect.fnUntraced(function* (on: "resume" | "dismiss", medium: Medium) {
    yield* FiberHandle.awaitEmpty(finding);
    const state = store.getState();
    const shown = on === "resume" && state.offers.length > 0 ? state.offers : state.parked;
    const parked = shown.find((one) => one.medium === medium);
    if (!parked || (yield* isSecondTap(on))) return undefined;
    yield* noteTap(on);
    return parked;
  });

  /** Plays a Book or an Episode from its Place. */
  const playSpoken = Effect.fnUntraced(function* (item: SpokenItem) {
    yield* FiberHandle.awaitEmpty(finding);
    if (isCurrentSpoken(item)) return yield* playCurrent(true);
    const spoken = findSpoken(item);
    if (!spoken) return yield* new PlayerFailure({ reason: "unavailable" });
    yield* switchToSpoken(spoken);
  });

  const orderAt = (index: number): QueueOrder => ({
    tracks: store.getState().queue ?? [],
    index,
    unshuffled,
  });

  /** Goes on with the Track after the current one, or stops when there is none. */
  const removeCurrent = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    yield* cancelSleepEnd;
    yield* noteQueueChange(now);
    const rest = removeTrack(orderAt(now.index), now.index);
    const follows = rest.tracks[now.index] !== undefined;
    const next = follows ? now.index : 0;
    const isOver = !follows && store.getState().repeat !== "queue";
    if (isOver || isWaiting()) {
      if (isOver) yield* FiberHandle.clear(starting);
      const isHeard = !isOver && isPlaying({ player: now });
      choose({ ...rest, index: next }, isHeard ? "playing" : "paused");
      yield* keep();
      if (isOver) yield* player.pause;
      return;
    }
    const before = follows ? now.index + 1 : 0;
    const item = items?.[before];
    const list = show({ ...rest, index: next }, item);
    pass = undefined;
    showPlayer({ ...now, index: next, item, positionSeconds: 0 });
    yield* keep();
    yield* together(player.skipTo(before), player.changeList(list, next));
  });

  /** Changes the Queue around the current Track, which goes on as it is. Gives the Queue afterwards. */
  const change = (
    edit: (queue: QueueOrder) => QueueOrder,
    /** What comes next once the Queue has ended. */
    startAt = 0,
  ) =>
    Effect.gen(function* () {
      const now = yield* here;
      const current = items?.[now.index];
      if (!store.getState().queue || !current) return undefined;
      const queue = edit(orderAt(now.index));
      if (queue.tracks !== store.getState().queue) yield* noteQueueChange(now);
      if (now.status === "ended") {
        choose({ ...queue, index: startAt }, "paused");
        yield* keep();
        return queue;
      }
      // A player can't change what is heard already.
      const list = show(queue, current);
      showPlayer({ ...now, index: queue.index, item: current });
      yield* keep();
      if (isLoaded) yield* player.changeList(list, queue.index);
      return queue;
    });

  const playList = (
    list: Pick<PlaybackPlan, "items" | "start">,
    resolveFiles: PlaybackPlan["resolve"] = resolve,
  ) =>
    Effect.gen(function* () {
      yield* refreshPlace;
      yield* leaveSpokenForMusic;
      owner = musicAccount();
      pass = undefined;
      unheardHere = undefined;
      items = undefined;
      isLoaded = false;
      unshuffled = undefined;
      queueChange = undefined;
      store.setState({
        queue: undefined,
        shuffled: false,
        repeat: "off",
        book: undefined,
        episode: undefined,
        parked: parkedBeside(undefined),
      });
      yield* together(player.setRepeat("off"), player.prepare({ ...list, resolve: resolveFiles }));
    });

  /** Ends when the work does, or when a pause or another list takes its place. */
  const start = (work: Effect.Effect<void, PlayerFailure>, onlyIfMissing = false) =>
    FiberHandle.run(starting, work, { onlyIfMissing }).pipe(
      Effect.flatMap(Fiber.join),
      Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void),
    );

  const carryOn = Effect.fnUntraced(function* (isChosen: boolean) {
    yield* FiberHandle.awaitEmpty(finding);
    const last = lastListening && (yield* lastListening.find);
    if (last) {
      yield* playList(last);
      return yield* player.play;
    }
    // What the listener chose by its name isn't exchanged for another Medium.
    const answer = isChosen ? undefined : yield* checkFirst;
    const spoken = currentSpoken(store.getState());
    if (spoken) {
      const item = mediaOf(spoken);
      const found = answer?.progress?.find((one) => isSameItem(one, item));
      const known = answer && (answer.progress ? Option.some(found) : Option.none());
      // Unless the server answers while it is current, the last known Place has to do.
      const read = known ?? (yield* checking(readProgressOf(item)));
      // The library can have a newer one than was kept.
      return yield* startSpoken(findSpoken(item) ?? spoken, read);
    }
    if (!answer) yield* checkQueue;
    else if (queueChange) yield* giveWayTo(answer.queue ?? undefined);
    if (store.getState().queue && (yield* here).status === "ended") choose(orderAt(0), "playing");
    yield* playQueue;
  });

  /** Where this device's Queue is, unless that was already taken over from another device. */
  function queueOrigin(): Extract<Origin, { queue: KeptQueue }> | undefined {
    if (continued && "queue" in continued.from) return continued.from;
    const isOwn = !unheardHere || currentSpoken(store.getState()) !== undefined;
    const own = toKeep();
    const queue = isOwn ? (own ? withoutLeaving(own) : parkedQueue()) : undefined;
    return queue && queue.tracks.length > 0 ? { queue } : undefined;
  }

  /** Where this device is in a Book or an Episode, if there is anything to go back to. */
  function spokenOrigin(spoken: Spoken): Origin | undefined {
    const from = continued?.from;
    if (from && "spoken" in from && mediumOf(from.spoken) === mediumOf(spoken)) return from;
    const own = placeFor(mediaOf(spoken));
    if (!own || !(own.leftAt > 0) || own.finished || isDismissed(own, undefined, spokenClockAhead))
      return undefined;
    // That one has an offer of its own, without a notice.
    if (own.unsettled) return undefined;
    return { spoken, positionSeconds: own.positionSeconds };
  }

  /** Says that the listener was moved to where another device was, and offers the way back. */
  const tellContinued = Effect.fnUntraced(function* (
    from: Origin,
    isNoticeable: boolean,
    deviceName?: string,
  ) {
    // It was told when this device showed that Place.
    if (continued?.from === from) return;
    const moved: Continued = { from, heardSeconds: 0 };
    continued = moved;
    if (!notices || from.isDismissed) return;
    if (!isNoticeable) return yield* notices.clear("continued");
    yield* notices.show({
      type: "continued",
      ...(deviceName === undefined ? {} : { device: deviceName }),
      action: Effect.suspend(() =>
        continued === moved ? Effect.catch(goBackTo(from), failLater) : Effect.void,
      ),
      onDismiss: Effect.sync(() => {
        from.isDismissed = true;
      }),
    });
  });

  /** Gives the player what is shown, paused, because the lock screen shows what the player has. */
  const reload = (work: typeof loadQueue) =>
    Effect.ignore(together(player.pause, work), { log: false });

  /** What was found so far is older than what the listener now does here. */
  function outdoOthers() {
    const { queue, progress } = elsewhere;
    if (queue && queue.savedAt !== queueSharing.seen)
      queueSharing = { ...queueSharing, seen: queue.savedAt };
    if (progress) outdone = new Map(progress.map((one) => [progressId(one), one.updatedAt]));
    elsewhere = {};
  }

  /** Goes on from another device's Queue, paused. */
  const continueQueue = Effect.fnUntraced(function* ({ queue: found, at }: QueueCandidate) {
    const track = found.tracks[found.index];
    if (!track) return;
    const isReloading = isLoaded;
    const origin = queueOrigin();
    const own = origin?.queue;
    const isSame = own !== undefined && hasSameTracks(own.tracks, found.tracks);
    yield* leaveSpokenForMusic;
    // From here to the save, nothing waits, so that no other save comes in between.
    if (origin && !origin.recent && !isSame)
      origin.recent = yield* kept?.setAside(origin.queue) ?? Effect.undefined;
    // It is another account's.
    else if (!origin && heldBack) yield* kept?.setAside(heldBack) ?? Effect.void;
    heldBack = undefined;
    owner = account;
    queueChange = undefined;
    choose(
      {
        tracks: isSame ? own.tracks : found.tracks,
        index: found.index,
        unshuffled: isSame ? own.unshuffled : undefined,
      },
      "paused",
      {
        positionSeconds: Math.min(found.positionSeconds, track.durationSeconds),
        repeat: isSame ? own.repeat : "off",
      },
    );
    shared?.giveUp();
    unheardHere = { at };
    queueLeftAt = at;
    queueUsedAt = undefined;
    queueSharing = { ...queueSharing, seen: found.savedAt };
    showRecent();
    lastKept = undefined;
    yield* keep();
    yield* notices?.clear("queue-replaced") ?? Effect.void;
    if (isReloading) yield* reload(loadQueue);
    if (!origin) return;
    const isNoticeable = isSame
      ? own.ended !== true &&
        (own.place.index !== found.index || isFar(own.place.positionSeconds, found.positionSeconds))
      : true;
    yield* tellContinued(origin, isNoticeable, deviceOf(found.device));
  }, Effect.uninterruptible);

  const showPaused = (spoken: Spoken, positionSeconds: number) => {
    chooseSpoken(spoken, "paused", positionSeconds);
    unheard = { from: positionSeconds, to: positionSeconds };
    if (spokenOwner) places?.setCurrent(spokenOwner, spoken);
  };

  /** Goes on from another device's Place in a Book or an Episode, paused. */
  const continueSpoken = Effect.fnUntraced(function* (
    spoken: Spoken,
    progress: SpokenItem & Progress,
    at: number,
  ) {
    const item = mediaOf(spoken);
    const isReloading = isLoaded;
    // It can be another one than what was played last here.
    const last = spokenOwner && places?.last(spokenOwner, mediumOf(spoken));
    const origin = (last && spokenOrigin(last)) ?? spokenOrigin(spoken);
    const { positionSeconds } = goesOnFrom(spoken, placeFor(item), progress);
    yield* parkForSpoken;
    const place = placeFor(item);
    showPaused(spoken, positionSeconds);
    spokenStart = { before: place?.serverTime, known: knownOf(progress, Option.some(progress)) };
    unheardHere = { at, progress };
    // Without one, it couldn't be found after a restart.
    if (!place) putPlace(item, { positionSeconds, finished: false });
    yield* savePlaces;
    if (isReloading) yield* reload(loadSpoken);
    if (origin) yield* tellContinued(origin, isFarFrom(origin, spoken, positionSeconds));
  }, Effect.uninterruptible);

  /** Goes back to where this device was, and goes on doing what it does now. */
  const goBackTo = Effect.fnUntraced(function* (
    from: Origin,
  ): Effect.fn.Return<void, PlayerFailure> {
    const status = willPause(store.getState()) ? "playing" : "paused";
    continued = undefined;
    outdoOthers();
    if ("queue" in from) {
      const { queue, recent } = from;
      if (recent) yield* bringBack(recent, status);
      else {
        yield* FiberHandle.clear(starting);
        showKept(queue);
        showPlayer({ status });
      }
      // The listener wants this one now, which makes it the latest.
      queueLeftAt = queueUsedAt = yield* Clock.currentTimeMillis;
      const chosen = toKeep();
      if (chosen) yield* save(chosen);
      if (!recent) yield* status === "playing" ? start(playQueue) : reload(loadQueue);
      return yield* shared?.takeOver ?? Effect.void;
    }
    const { spoken, positionSeconds } = from;
    const item = mediaOf(spoken);
    /** The listener wants this Place now, so it is later than what the server has. */
    const keepOwn = Effect.fnUntraced(function* (known: Partial<SpokenPlace> | undefined) {
      yield* progressSync?.claim(item) ?? Effect.void;
      putPlace(
        item,
        {
          positionSeconds,
          finished: false,
          slept: false,
          leftAt: yield* Clock.currentTimeMillis,
          ...known,
        },
        { durationSeconds: spoken.durationSeconds, isPlayed: true },
      );
    });
    if (isCurrentSpoken(item)) {
      const known = spokenStart?.known;
      yield* seek(positionSeconds);
      yield* keepOwn(known);
      return yield* savePlaces;
    }
    const isUnchanged = markPlace();
    // It can have moved on elsewhere before the other one was played there.
    const read = yield* readProgressOf(item);
    const known = knownOf(
      Option.getOrElse(read, () => serverProgress(item)),
      read,
    );
    if (status === "playing")
      return yield* start(
        Effect.gen(function* () {
          yield* parkForSpoken;
          yield* keepOwn(known);
          yield* startSpoken(spoken, read);
        }),
      );
    if (!isUnchanged()) return;
    const isReloading = isLoaded;
    yield* parkForSpoken;
    showPaused(spoken, positionSeconds);
    yield* keepOwn(known);
    yield* savePlaces;
    if (isReloading) yield* reload(loadSpoken);
  });

  /** The server's Queue, if another device played it after what was last heard here. */
  const queueFrom = Effect.fnUntraced(function* (queue: SharedQueue) {
    if (!shared || !queue.tracks[queue.index]) return undefined;
    const own = store.getState().queue ? toKeep() : parkedQueue();
    const hasOwn = own !== undefined || queueSharing.at !== undefined;
    // An earlier install can have had this device's name.
    if (shared.isOwnName(queue.device) && hasOwn) return undefined;
    const clockAhead = yield* shared.clockAhead;
    if (!isPlayedLater(queue, own?.leftAt, queueSharing, clockAhead)) return undefined;
    return { queue, at: queue.savedAt - (clockAhead ?? 0) } satisfies QueueCandidate;
  });

  /** What was played last on another device, if that is newer than what is current here. */
  const latestElsewhere = Effect.fnUntraced(function* (
    { queue, progress = [] }: Elsewhere,
    /** Leaves out what the library doesn't have. */
    onlyKnown = false,
  ) {
    const candidates: Array<Candidate> = [];
    // One that was changed here only gives way once it plays.
    const isChanged = (store.getState().queue ? queueChange : parkedQueue()?.changed) !== undefined;
    const newer = queue && !isChanged ? yield* queueFrom(queue) : undefined;
    if (newer) candidates.push(newer);
    for (const one of progress) {
      const place = placeFor(one);
      // The library may not have it yet.
      const last =
        spokenOwner && places?.last(spokenOwner, one.kind === "book" ? "audiobook" : "podcast");
      const spoken = findSpoken(one) ?? (last && isSameItem(mediaOf(last), one) ? last : undefined);
      if (onlyKnown && !spoken) continue;
      const goesOn = goesOnFrom(spoken ?? { durationSeconds: 0 }, place, one);
      if (
        goesOn.isElsewhere &&
        !goesOn.finished &&
        goesOn.positionSeconds > 0 &&
        !isDismissed(place, one, spokenClockAhead) &&
        outdone.get(progressId(one)) !== one.updatedAt &&
        !(sought && isSameItem(sought.item, one) && sought.serverTime === one.updatedAt)
      )
        candidates.push({ spoken, progress: one, at: one.updatedAt - spokenClockAhead });
    }
    let [latest] = candidates;
    if (!latest) return undefined;
    for (const one of candidates) if (one.at > latest.at) latest = one;

    const current = currentSpoken(store.getState());
    const isOutdated = candidates.some((one) =>
      "queue" in one
        ? store.getState().queue !== undefined
        : current !== undefined && isSameItem(mediaOf(current), one.progress),
    );
    const ownPlace = current && placeFor(mediaOf(current));
    const ownAt = Math.max(
      unheardHere?.at ?? 0,
      ...(current
        ? [ownPlace?.leftAt ?? 0]
        : store.getState().queue
          ? [queueLeftAt ?? 0, queueChange?.at ?? 0]
          : []),
    );
    return isOutdated || latest.at > ownAt ? latest : undefined;
  });

  const showLatestSpoken = ({ spoken, progress, at }: Exclude<Candidate, QueueCandidate>) =>
    // It can be shown already.
    !spoken ||
    (unheardHere?.progress?.updatedAt === progress.updatedAt && isCurrentSpoken(progress))
      ? Effect.void
      : continueSpoken(spoken, progress, at);

  /** Shows what was played last on any device, if that isn't what is current. */
  const continueLatest = Effect.fnUntraced(function* (found: Elsewhere, isPlayed = false) {
    const latest = yield* latestElsewhere(found);
    stillWantsMissing = undefined;
    if (!latest) return;
    if ("queue" in latest) return yield* continueQueue(latest);
    if (latest.spoken) return yield* showLatestSpoken(latest);
    // Play can't wait for the library to have it, so it goes on with what was played before that.
    const known = isPlayed ? yield* latestElsewhere(found, true) : undefined;
    if (known && "queue" in known) yield* continueQueue(known);
    else if (known) yield* showLatestSpoken(known);
    else stillWantsMissing = markPlace();
  });

  const isIdle = () =>
    !isPlaying(store.getState()) && Option.isNone(FiberHandle.getUnsafe(starting));

  /** Asks both servers at once, and keeps each answer as it comes. Says whether both answered. */
  const askServers = Effect.gen(function* () {
    const found: Elsewhere = (elsewhere = {});
    const readAll = progressSync?.readAll;
    const readQueue =
      shared && signedInTo(account, device)
        ? Effect.map(shared.latest, (queue) => {
            found.queue = queue ?? null;
          })
        : Effect.void;
    const readProgress =
      readAll && signedInTo(spokenOwner, spokenDevice)
        ? readAll.pipe(
            Effect.map(({ items: all }) => {
              found.progress = all;
            }),
            Effect.andThen(noteSpokenClock),
          )
        : Effect.void;
    const answers = yield* Effect.all(
      [Effect.isSuccess(readQueue), Effect.isSuccess(readProgress)],
      {
        concurrency: "unbounded",
      },
    );
    return answers.every((answered) => answered);
  });

  /** Unless something plays, shows what was listened to last on any device. It never starts anything. */
  const ask = Effect.suspend(() => {
    const work = Effect.gen(function* () {
      yield* FiberHandle.awaitEmpty(finding);
      if (isPlaying(store.getState())) return;
      const isUnchanged = markPlace();
      if (yield* askServers) answeredAt = yield* Clock.currentTimeMillis;
      // A Play that waits for this uses the answer itself.
      if (isIdle() && isUnchanged()) yield* continueLatest(elsewhere);
    });
    return Effect.asVoid(FiberHandle.run(asking, work));
  });
  /** Whether the servers said it only just now. One that failed is asked again. */
  const hasJustAsked = Effect.map(
    Clock.currentTimeMillis,
    (now) => answeredAt !== undefined && now - answeredAt < LOOK_EVERY_MILLIS,
  );
  /** For when the app comes back, which can be often, or a Source can be reached again. */
  const lookElsewhere = Effect.gen(function* () {
    if (isIdle() && !(yield* hasJustAsked)) yield* ask;
  });

  /**
   * The first Play since the app opened waits up to a second to hear what was played last on any device. Gives
   * the answer, or nothing if that is known already.
   */
  const checkFirst = Effect.gen(function* () {
    if (hasPlayed || (!shared && !progressSync) || (yield* hasJustAsked)) return undefined;
    if (Option.isNone(FiberHandle.getUnsafe(asking))) yield* ask;
    const isUnchanged = markPlace();
    yield* checking(Effect.timeoutOption(FiberHandle.awaitEmpty(asking), "1 second"));
    const found = elsewhere;
    if (isUnchanged()) yield* continueLatest(found, true);
    return found;
  });

  /** Shows a kept Queue as the current one, paused, or as it ended. */
  function showKept(found: KeptQueue) {
    owner = found.owner;
    queueChange = found.changed;
    const { tracks, place, repeat, ended } = found;
    const queue = { tracks, index: place.index, unshuffled: found.unshuffled };
    choose(queue, ended ? "ended" : "paused", { positionSeconds: place.positionSeconds, repeat });
    pass = found.listening;
    queueLeftAt = found.leftAt;
  }

  /** What the listener set for each Show. */
  const showShowSettings = (saved: NonNullable<typeof places>, forAccount: SourceDetails) =>
    store.setState({
      showSpeeds: saved.speeds(forAccount),
      showsWithoutAutoPlay: saved.showsWithoutAutoPlay(forAccount),
    });

  const findKeptSpoken = Effect.gen(function* () {
    if (!spokenDevice || !places || !spokenOwner || soughtSpoken) return;
    const forAccount = spokenOwner;
    const isInOrder = yield* places.read;
    // It was removed meanwhile.
    if (spokenOwner !== forAccount) return;
    soughtSpoken = true;
    showShowSettings(places, spokenOwner);
    showPlaces(spokenOwner);
    yield* progressSync?.signal ?? Effect.void;
    if (!isInOrder) yield* spokenDevice.notices.show({ type: "places-damaged" });
    const spoken = places.current(spokenOwner);
    // What was played since the app opened is newer.
    if (isLoaded && store.getState().queue) return yield* makeMusicCurrent;
    if (!spoken || currentSpoken(store.getState()) || isLoaded) return;
    const place = placeFor(mediaOf(spoken));
    // Its Place was damaged. Shown at the beginning, it would seem to have been left there.
    if (!place) return;
    heldBack = toKeep() ?? heldBack;
    const { finished, ...goesOn } = goesOnFrom(spoken, place, undefined);
    const positionSeconds = finished ? spoken.durationSeconds : goesOn.positionSeconds;
    chooseSpoken(spoken, finished ? "ended" : "paused", positionSeconds);
    unheard = { from: positionSeconds, to: positionSeconds };
  });

  const findQueue = Effect.gen(function* () {
    if (!account || soughtQueue) return;
    const forAccount = account;
    const found = yield* kept?.find ?? Effect.undefined;
    // It was removed meanwhile.
    if (account !== forAccount) return;
    soughtQueue = true;
    heldBack = undefined;
    queueSharing = kept?.sharing(account) ?? {};
    showRecent();
    if (kept?.isRecentDamaged()) yield* tellUnreadable;
    if (!found) return;
    const isOurs = isSameAccount(found.owner, account);
    if (isOurs) lastKept = found;
    if (!isOurs || currentSpoken(store.getState())) {
      heldBack = found;
      showParked();
    } else showKept(found);
    if (isOurs && queueSharing.isUnsent && !found.changed) {
      const { tracks, place, leftAt } = found;
      shared?.goOnWith({ owner: found.owner, tracks, ...place, isPlaying: false, leftAt });
    }
    const track = found.tracks[found.place.index];
    const { listening } = found;
    if (isOurs && device?.plays && track && listening?.playedAt !== undefined) {
      yield* Effect.forkIn(
        device.plays.record(account, track, listening.playedAt, listening.id),
        scope,
      );
    }
  });

  const tellGone = ({ title }: { readonly title: string }) =>
    notices?.show({ type: "gone-from-server", title }) ?? Effect.void;

  /** Takes Tracks out of the current Queue. One that plays stays until something else does, or a pause. */
  const leaveQueue = Effect.fnUntraced(function* (alsoGone?: ReadonlySet<string>) {
    const trackIds = new Set([...leavingTracks, ...(alsoGone ?? [])]);
    leavingTracks = new Set();
    if (!store.getState().queue) return;
    const now = yield* here;
    const before = orderAt(now.index);
    const current = before.tracks[now.index];
    const isCurrentOut = current !== undefined && trackIds.has(current.id);
    const stays = isCurrentOut && willPause({ ...store.getState(), player: now });
    if (stays) leavingTracks = new Set([current.id]);
    const rest = leaveOut(before, ({ id }, at) => trackIds.has(id) && !(stays && at === now.index));
    if (rest === before) {
      const own = stays && toKeep();
      return own ? yield* save(own) : undefined;
    }
    if (rest.tracks.length === 0) return yield* empty;
    if (now.status === "ended") {
      choose(rest, "ended");
      return yield* keep();
    }
    const item = items?.[now.index];
    if (isCurrentOut && !stays) {
      const isReloading = isLoaded;
      yield* cancelSleepEnd;
      choose(rest, "paused");
      yield* keep();
      if (isReloading) yield* reload(loadQueue);
      return;
    }
    const list = show(rest, item);
    showPlayer({ ...now, index: rest.index, item });
    yield* keep();
    if (isLoaded) yield* Effect.ignore(player.changeList(list, rest.index));
  });

  /** What the server no longer has leaves every Queue, which the listener didn't ask for. */
  const followRemovedTracks = Effect.fnUntraced(function* ({ owner: of, trackIds }: RemovedTracks) {
    yield* FiberHandle.awaitEmpty(finding);
    if (!kept || !account || !isSameAccount(of, account)) return;
    const { queue, player: now } = store.getState();
    const parked = parkedQueue();
    const current = queue ? queue[now.index] : parked?.tracks[parked.place.index];
    yield* leaveQueue(trackIds);
    const rest = parked && queueWithout(parked, trackIds);
    if (parked && rest !== parked && heldBack === parked) {
      heldBack = rest;
      showParked();
      yield* save(rest ?? { ...emptyQueue, owner: parked.owner });
    }
    const origin = continued?.from;
    if (origin && "queue" in origin) {
      const left = queueWithout(origin.queue, trackIds);
      if (left) origin.queue = left;
      else yield* forgetContinued;
    }
    const recent = kept.recent();
    yield* kept.leaveOut(of, trackIds);
    if (recent !== kept.recent()) {
      showRecent();
      yield* kept.save().pipe(Effect.catch((error) => logProblem("queue.save", { error })));
    }
    if (current && trackIds.has(current.id)) yield* tellGone(current);
  });

  const isGone = (item: SpokenMedia, forAccount: SourceDetails) =>
    (item.kind === "book"
      ? spokenDevice?.library.books.isGone?.(item.id, forAccount)
      : spokenDevice?.library.shows.isGone?.(item, forAccount)) === true;

  /** A Place that the server has nothing for can't be sent. It stays on the device. */
  function giveUpSending(forAccount: SourceDetails) {
    for (const { pending: _pending, dismissed, ...place } of places?.unsent(forAccount) ?? []) {
      if (!isGone(place.item, forAccount)) continue;
      places?.put(forAccount, {
        ...place,
        ...(dismissed && { dismissed: { serverTime: 0, ...dismissed } }),
      });
    }
    showPlaces(forAccount);
  }

  /** What the server no longer has isn't Parked, nor current once it doesn't play. */
  const leaveGoneSpoken = Effect.gen(function* () {
    const forAccount = signedInTo(spokenOwner, spokenDevice);
    if (!places || !forAccount || isCarryingOn) return;
    let hasLeft = false;
    for (const medium of ["audiobook", "podcast"] as const) {
      const spoken = places.last(forAccount, medium);
      if (!spoken || !isGone(mediaOf(spoken), forAccount)) continue;
      const item = mediaOf(spoken);
      const isTold = leavingSpoken !== undefined && isSameItem(leavingSpoken, item);
      const isShown = parkedOf(medium) !== undefined;
      if (isCurrentSpoken(item)) {
        const state = store.getState();
        if (willPause(state)) {
          leavingSpoken = item;
          if (!isTold) yield* tellGone(spoken);
          continue;
        }
        // The listener is choosing what comes after it.
        if (state.offers.length > 0) continue;
        yield* leaveSpoken;
        yield* drop;
        const queue = parkedQueue();
        if (queue) {
          heldBack = undefined;
          showKept(queue);
        }
      }
      if (isTold) leavingSpoken = undefined;
      else if (isShown) yield* tellGone(spoken);
      places.forgetLast(forAccount, medium);
      hasLeft = true;
    }
    const isWaitingToSend = places.unsent(forAccount).some(({ item }) => isGone(item, forAccount));
    if (isWaitingToSend) giveUpSending(forAccount);
    if (hasLeft) showParked();
    if (hasLeft || isWaitingToSend) yield* savePlaces;
  });

  // The Book or the Episode first, because the Queue is Parked when there is a current one.
  const find = Effect.andThen(Effect.andThen(findKeptSpoken, findQueue), leaveGoneSpoken);
  let looks = 0;
  /** Also ends the look before, which then no longer says when it is over. */
  const look = Effect.suspend(() => {
    const own = ++looks;
    store.setState({ isLooking: true });
    const over = Effect.sync(() => {
      if (own === looks) store.setState({ isLooking: false });
    });
    return FiberHandle.run(finding, Effect.ensuring(find, over));
  });

  /** Another account's Queue can't be played. */
  const forget = Effect.gen(function* () {
    owner = undefined;
    soughtQueue = false;
    queueSharing = {};
    store.setState({ recentQueues: [] });
    yield* device?.notices.clear("queue-replaced") ?? Effect.void;
    if (!currentSpoken(store.getState())) yield* drop;
  });

  /** The listener has signed in again. What the rejected sign-in stopped can go on, but not by itself. */
  const offerResume = Effect.fnUntraced(function* (isMusic: boolean) {
    const { playbackFailure, player: now } = store.getState();
    const { item } = now;
    if (
      !notices ||
      !item ||
      playbackFailure?.reason !== "sign-in-required" ||
      (item.medium === "music") !== isMusic
    )
      return;
    yield* notices.clear(STOPPED);
    // One that only failed to load while it was paused wasn't cut off.
    if (now.status !== "failed" || !wasCutOff) return;
    const { medium, title } = item;
    yield* notices.show({
      type: "resume-offered",
      cause: STOPPED,
      medium,
      title,
      action: play.pipe(Effect.catch((error) => logProblem("player.try-again", { error }))),
    });
  });

  const clearNotices = (causes: Iterable<NoticeCause>) =>
    Effect.forEach(causes, (cause) => notices?.clear(cause) ?? Effect.void, { discard: true });

  /** What was Parked is current once nothing else is. It stays paused. */
  const showParkedSpoken = Effect.fnUntraced(function* (
    parked: Exclude<Parked, { readonly medium: "music" }>,
  ) {
    const spoken = parkedSpoken(parked);
    if (spokenOwner) places?.setCurrent(spokenOwner, spoken);
    chooseSpoken(spoken, "paused", parked.positionSeconds);
    unheard = { from: parked.positionSeconds, to: parked.positionSeconds };
    // At once, because the lock screen shows what the player has.
    yield* Effect.ignore(start(loadSpoken));
  });

  /** What both have to forget once an account was removed. */
  function forgetAnswers() {
    elsewhere = {};
    answeredAt = undefined;
    stillWantsMissing = undefined;
  }

  /** Leaves nothing of the music, because its account was removed from this device. */
  const forgetMusic = Effect.gen(function* () {
    // At once, so that nothing more is saved for it.
    owner = undefined;
    account = undefined;
    heldBack = undefined;
    lastKept = undefined;
    soughtQueue = false;
    leavingTracks = new Set();
    kept?.forget();
    places?.forgetMusic();
    forgetAnswers();
    store.setState({ recentQueues: [] });
    if (continued && "queue" in continued.from) yield* forgetContinued;
    if (!currentSpoken(store.getState())) {
      yield* drop;
      yield* Effect.ignore(player.unload);
      const [parked] = store.getState().parked;
      if (parked && parked.medium !== "music") yield* showParkedSpoken(parked);
    }
    shared?.forget();
    queueSharing = {};
    showParked();
    yield* savePlaces;
    yield* clearNotices([...musicNotices, ...toldBroken]);
    toldBroken.clear();
    countBrokenAnew();
  });

  /** Leaves nothing of the Books and Shows, because their account was removed from this device. */
  const forgetSpoken = Effect.gen(function* () {
    // At once, so that nothing more is saved for it.
    spokenOwner = undefined;
    soughtSpoken = false;
    spokenStart = undefined;
    unheard = undefined;
    sought = undefined;
    leavingSpoken = undefined;
    isCarryingOn = false;
    spokenClockAhead = 0;
    outdone = new Map();
    stuckInUpNext.clear();
    places?.forget();
    progressSync?.forget();
    forgetAnswers();
    store.setState({
      bookPlaces: new Map(),
      recoverable: new Map(),
      showSpeeds: new Map(),
      showsWithoutAutoPlay: new Set(),
    });
    spokenDevice?.library.shows.followPlaces(new Map());
    if (continued && "spoken" in continued.from) yield* forgetContinued;
    if (currentSpoken(store.getState())) {
      yield* forgetWayBack;
      yield* drop;
      yield* Effect.ignore(player.unload);
      const queue = parkedQueue();
      if (queue) {
        heldBack = undefined;
        showKept(queue);
        yield* Effect.ignore(start(loadQueue));
      }
    }
    showParked();
    yield* clearNotices(spokenNotices);
  });

  /** What a server said before the listener signed in again doesn't count. */
  const lookAgain = Effect.suspend(() => {
    answeredAt = undefined;
    return lookElsewhere;
  });

  /** Whether the listener was signed out of the music, and of the Books and Shows, until now. */
  const signedOut = { music: false, spoken: false };

  const followAccount = Effect.fnUntraced(function* (next: AccountChange) {
    const isBack = signedOut.music;
    signedOut.music = !next;
    if (!next) return;
    if (next === "removed") return yield* forgetMusic;
    // Signed in again, which can be after its Queue stopped here.
    if (account && isSameAccount(account, next)) {
      yield* offerResume(true);
      yield* shared?.retry ?? Effect.void;
      return yield* isBack ? lookAgain : Effect.void;
    }
    if (account) yield* forget;
    account = next;
    answeredAt = undefined;
    hasPlayed = false;
    showParked();
    yield* look;
    yield* ask;
  });

  const followSpokenAccount = Effect.fnUntraced(function* (next: AccountChange) {
    const isBack = signedOut.spoken;
    signedOut.spoken = !next;
    if (!next) return;
    if (next === "removed") return yield* forgetSpoken;
    if (spokenOwner && isSameAccount(spokenOwner, next)) {
      yield* offerResume(false);
      return yield* isBack ? lookAgain : Effect.void;
    }
    if (currentSpoken(store.getState())) {
      yield* refreshPlace;
      yield* leaveSpoken;
      yield* drop;
      if (heldBack && account && isSameAccount(heldBack.owner, account)) {
        showKept(heldBack);
        heldBack = undefined;
      }
    }
    spokenOwner = next;
    answeredAt = undefined;
    hasPlayed = false;
    outdone = new Map();
    if (soughtSpoken && places) {
      showShowSettings(places, next);
      showPlaces(next);
    } else yield* look;
    yield* ask;
  });

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      // Another run of the app can't do it.
      yield* device?.notices.clear("queue-replaced") ?? Effect.void;
      yield* notices?.clear(STOPPED) ?? Effect.void;
      yield* forgetWayBack;
      yield* forgetContinued;
      yield* Effect.ignore(player.pause);
      if (isLoaded) showPlayer(yield* player.snapshot);
      const last = toKeep() ?? heldBack;
      if (kept && last) yield* Effect.ignore(kept.save(toSave(last)));
      if (!currentSpoken(store.getState())) return;
      yield* keepSpoken(true);
      if (places) yield* Effect.ignore(places.save);
    }),
  );
  /** The Track that is heard keeps its gain until the next one, because Android can't change it. */
  const followReplayGain = ({ settings }: MusicOnDeviceService) =>
    changesOf(settings, ({ replayGain }): ReplayGain => replayGain).pipe(
      Stream.changes,
      Stream.runForEach(() =>
        // One that has ended gets its gains when it starts over.
        store.getState().player.status === "ended"
          ? Effect.void
          : Effect.ignore(change((queue) => queue)),
      ),
    );
  if (device) yield* Effect.forkScoped(followReplayGain(device), { startImmediately: true });
  if (device?.removedTracks)
    yield* Effect.forkScoped(Stream.runForEach(device.removedTracks, followRemovedTracks));

  /** The current Book or Episode takes new skip lengths, and a new speed unless it has its own. */
  const followSpokenSettings = Effect.gen(function* () {
    const spoken = currentSpoken(store.getState());
    if (!spoken) return;
    const { speed: before } = store.getState().player;
    const last = items?.[0]?.skips;
    const { skips } = skipsOf(spoken);
    if (
      last?.backSeconds !== skips?.backSeconds ||
      last?.forwardSeconds !== skips?.forwardSeconds
    ) {
      const next = spokenItemOf(spoken, before);
      items = [next];
      showPlayer({ item: next });
      if (isLoaded) yield* player.changeList(items, 0);
    }
    const speed = speedOf(spoken);
    if (speed === before) return;
    showPlayer({ speed });
    if (isLoaded) yield* player.setSpeed(speed);
  });
  const untilLinedUp = (episodeId: string) =>
    Effect.callback<void>((resume) => {
      if (!upNext) return undefined;
      const check = () => {
        if (isLinedUp(episodeId)) resume(Effect.void);
      };
      check();
      const stop = upNext.state.subscribe(check);
      return Effect.sync(stop);
    });
  if (spokenDevice) {
    yield* changesOf(spokenDevice.settings, (settings) => settings).pipe(
      Stream.runForEach(() => Effect.ignore(followSpokenSettings)),
      Effect.forkScoped({ startImmediately: true }),
    );
    // What is Parked can go on or be finished on another device.
    const { books, shows } = spokenDevice.library;
    yield* shows.finished.pipe(
      Stream.runForEach((id) => {
        const item = { kind: "episode", id } as const;
        // If this only repeats what was finished here, it was lined up again since.
        if (!isFinishedElsewhere(placeFor(item), serverProgress(item))) return Effect.void;
        // Up Next may not have been read yet. Much later, it would be lined up to be heard again.
        return untilLinedUp(id).pipe(
          Effect.andThen(leaveUpNext(item)),
          Effect.timeoutOption("1 minute"),
          Effect.forkIn(scope, { startImmediately: true }),
        );
      }),
      Effect.forkScoped({ startImmediately: true }),
    );
    // It can also have a Book or an Episode by now that was played elsewhere.
    const followLibrary = Effect.suspend(() => {
      showRecoverable();
      showParked();
      const goOn = stillWantsMissing?.() && isIdle() ? continueLatest(elsewhere) : Effect.void;
      // What is still being looked for is checked once it was found.
      const isFinding = Option.isSome(FiberHandle.getUnsafe(finding));
      return isFinding ? goOn : Effect.andThen(leaveGoneSpoken, goOn);
    });
    for (const { state } of [books, shows]) {
      yield* changesOf(state, () => undefined).pipe(
        Stream.runForEach(() => followLibrary),
        Effect.forkScoped({ startImmediately: true }),
      );
    }
  }

  const stopStarting = Effect.andThen(FiberHandle.clear(finding), FiberHandle.clear(starting));

  const seek = Effect.fnUntraced(function* (positionSeconds: number) {
    const { item } = yield* here;
    if (!item) return;
    // The listener goes back in what has ended, instead of on with the next one.
    if (isCarryingOn && store.getState().player.status === "ended") yield* stopStarting;
    if (!isWaiting()) yield* player.seek(positionSeconds);
    else {
      if (!(positionSeconds >= 0 && positionSeconds <= item.durationSeconds))
        return yield* invalidPosition;
      const { sleepTimer } = store.getState();
      if (sleepTimer && sleepTimer.kind !== "time" && positionSeconds >= sleepTimer.positionSeconds)
        yield* cancelSleepEnd;
    }
    unheard = undefined;
    unheardHere = undefined;
    if (store.getState().queue) queueUsedAt = yield* Clock.currentTimeMillis;
    // The player soon says so too, but only this knows that it was a seek.
    if (items) {
      const spoken = currentSpoken(store.getState());
      const { status } = store.getState().player;
      // A player would say whether it has ended. One that isn't loaded has to be told here.
      const hasEnded = spoken && isAtEnd(spoken.durationSeconds, positionSeconds);
      if (!isWaiting()) showPlayer({ positionSeconds, sleepPaused: false });
      else if (hasEnded) {
        yield* leaveUpNext(mediaOf(spoken));
        showPlayer({ positionSeconds, status: "ended" });
      } else
        showPlayer({
          positionSeconds,
          sleepPaused: false,
          ...(status === "ended" && { status: "paused" }),
        });
      const place = spoken && placeFor(mediaOf(spoken));
      if (place?.unsettled && !isPlaying(store.getState()))
        sought = {
          item: place.item,
          to: positionSeconds,
          serverTime: place.unsettled.updatedAt,
        };
    }
    yield* keep(true);
  });

  /** The Book or the Episode plays on. Without a Parked Queue, this makes one. */
  const addToParked = Effect.fnUntraced(function* (added: ReadonlyArray<Track>, where: AddedWhere) {
    const queueOwner = musicAccount();
    if (!queueOwner) return;
    const before = parkedQueue();
    if (!before) yield* setAside;
    const {
      ended = false,
      tracks: old,
      ...queue
    }: KeptQueue = before ?? { ...emptyQueue, owner: queueOwner };
    const index = ended ? old.length - 1 : queue.place.index;
    const order = addTracks({ tracks: old, index, unshuffled: queue.unshuffled }, added, where);
    heldBack = {
      ...queue,
      tracks: order.tracks,
      unshuffled: order.unshuffled,
      // One that ended goes on with the first that was added, as it would if it were current.
      place: ended ? { index: old.length, positionSeconds: 0 } : queue.place,
      changed: queue.changed ?? (yield* noteChange),
    };
    showParked();
    yield* save(heldBack);
  });

  /** Goes to another place in the current Book, and offers the way back. */
  const goTo = Effect.fnUntraced(function* (positionSeconds: number, bookmarkBookId?: string) {
    const now = yield* here;
    if (
      bookmarkBookId !== undefined &&
      (now.item?.id !== bookmarkBookId || now.item.medium !== "audiobook")
    )
      return;
    // The first place is the one worth going back to, also after trying several Chapters or bookmarks.
    const from = wayBack?.from ?? now.positionSeconds;
    yield* seek(positionSeconds);
    if (!spokenDevice || (now.status === "ended" && bookmarkBookId === undefined)) return;
    if (bookmarkBookId !== undefined && store.getState().book?.id !== bookmarkBookId) return;
    wayBack = { from, heardSeconds: 0 };
    const goBack = Effect.suspend(() => {
      wayBack = undefined;
      return Effect.catch(seek(from), failLater);
    });
    const onDismiss = Effect.sync(() => {
      wayBack = undefined;
    });
    yield* spokenDevice.notices.show({
      type: "jumped",
      ...(bookmarkBookId === undefined ? {} : { to: "bookmark" }),
      action: goBack,
      onDismiss,
    });
  });

  /** Takes each offer of a way back away once enough was listened to. */
  const countWayBack = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    const elapsed = now.positionSeconds - previous.positionSeconds;
    if (now.positionRevision !== previous.positionRevision || elapsed <= 0) return;
    const heardSeconds = elapsed / now.speed;
    if (wayBack && !notices?.isHeld?.("jumped")) {
      wayBack.heardSeconds += heardSeconds;
      if (wayBack.heardSeconds >= WAY_BACK_SECONDS) yield* forgetWayBack;
    }
    if (continued && !notices?.isHeld?.("continued")) {
      continued.heardSeconds += heardSeconds;
      if (continued.heardSeconds >= WAY_BACK_SECONDS) yield* forgetContinued;
    }
  });

  const goToChapter = Effect.fnUntraced(function* (index: number) {
    const chapter = store.getState().book?.chapters[index];
    if (!chapter) return yield* invalidPosition;
    yield* goTo(chapter.startSeconds);
  });

  /** Kept for all Episodes of a Show. The one that plays takes it at once. */
  const setShowSpeed = Effect.fnUntraced(function* (showId: string, wanted: number) {
    if (!Number.isFinite(wanted)) return yield* invalidPosition;
    if (!places || !spokenOwner) return yield* new PlayerFailure({ reason: "unavailable" });
    const speed = toSpeed(wanted);
    places.putSpeed(spokenOwner, showId, speed);
    store.setState({ showSpeeds: places.speeds(spokenOwner) });
    const isCurrent = store.getState().episode?.showId === showId;
    if (isCurrent) showPlayer({ speed });
    yield* savePlaces;
    if (isCurrent && isLoaded) yield* player.setSpeed(speed);
  });

  /** Whether the next Episode of a Show plays by itself. */
  const setAutoPlay = Effect.fnUntraced(function* (showId: string, on: boolean) {
    if (!places || !spokenOwner) return yield* new PlayerFailure({ reason: "unavailable" });
    places.putAutoPlay(spokenOwner, showId, on);
    showShowSettings(places, spokenOwner);
    yield* savePlaces;
  });

  /** For a Book, it is kept as that Book's own, and for an Episode as its Show's. */
  const setSpeed = Effect.fnUntraced(function* (wanted: number) {
    const { book, episode } = store.getState();
    if (episode) return yield* setShowSpeed(episode.showId, wanted);
    if (!book) return yield* player.setSpeed(wanted);
    if (!Number.isFinite(wanted)) return yield* invalidPosition;
    const speed = toSpeed(wanted);
    showPlayer({ speed });
    putPlace(mediaOf(book), { speed });
    yield* savePlaces;
    if (isLoaded) yield* player.setSpeed(speed);
  });

  /** Goes on with the current Book or Episode, which the player already has. */
  const resumeLoadedSpoken = Effect.fnUntraced(function* (spoken: Spoken, now: PlayerSnapshot) {
    const item = mediaOf(spoken);
    const place = placeFor(item);
    const cached = serverProgress(item);
    const away = (yield* Clock.currentTimeMillis) - (place?.leftAt ?? 0);
    const isUnchanged = markPlace();
    const read = away >= CHECK_AFTER_MILLIS ? yield* checking(readProgressOf(item)) : Option.none();
    const progress = Option.getOrElse(read, () => cached);
    const goesOn = goesOnFrom(spoken, place, progress);
    // The listener sees where it is, and that is one of the two Places.
    const hasEnded = goesOn.finished && !place?.unsettled;
    if (isUnchanged() && !sought && (hasEnded || (goesOn.isElsewhere && Option.isSome(read))))
      return yield* startSpoken(spoken, read);
    sought = undefined;
    yield* progressSync?.claim(item) ?? Effect.void;
    const from = unheard?.from ?? now.positionSeconds;
    const to = Math.min(now.positionSeconds, yield* resumesAt(item, from, false));
    unheard = { from, to };
    if (to === now.positionSeconds) return yield* player.play;
    showPlayer({ positionSeconds: to });
    // The player can be at the very end after a sleep pause. Land before asking it to start.
    if (now.sleepPaused) yield* Effect.andThen(player.seek(to), player.play);
    else yield* together(player.seek(to), player.play);
  });

  const resumeLoadedQueue = Effect.gen(function* () {
    yield* checkQueue;
    yield* isWaiting() ? playQueue : player.play;
  });

  const playCurrent = Effect.fnUntraced(function* (isChosen: boolean) {
    const now = yield* here;
    const spoken = currentSpoken(store.getState());
    const isOver =
      now.status === "ended" && (spoken !== undefined || store.getState().queue !== undefined);
    if (isWaiting() || isOver || now.status === "idle" || (spoken && unheardHere))
      yield* start(carryOn(isChosen), true);
    else if (isPlaying({ player: now })) yield* player.play;
    else if (spoken) yield* start(resumeLoadedSpoken(spoken, now), true);
    else if (store.getState().queue) yield* start(resumeLoadedQueue, true);
    else yield* player.play;
  });
  /** Before any was heard, this can go on with another Medium. */
  const play = playCurrent(false);

  type NextOnDevice = { readonly title: string } & (
    | { readonly index: number }
    | { readonly episode: EpisodeInShow }
  );
  /** The next one after an item that is Downloaded, in the order in which they would play. */
  const findNextOnDevice = Effect.fnUntraced(function* (
    item: PlaybackItem,
  ): Effect.fn.Return<NextOnDevice | undefined> {
    const { queue, repeat, episode, player: now } = store.getState();
    if (queue) {
      const list = items ?? [];
      // It can be the one after the current one, and a Track can be in the Queue twice.
      const isIt = ({ id }: PlaybackItem) => id === item.id;
      const ahead = list.findIndex((one, at) => at >= now.index && isIt(one));
      const from = ahead >= 0 ? ahead : list.findIndex(isIt);
      const later = Array.from(list.entries()).slice(from + 1);
      const earlier = repeat === "queue" ? Array.from(list.entries()).slice(0, from) : [];
      for (const [index, one] of [...later, ...earlier])
        if (yield* isOnDevice(one)) return { index, title: one.title };
    } else if (episode) {
      for (const one of episodesAfter(episode))
        if (yield* isOnDevice(spokenItemOf(one, 1))) return { episode: one, title: one.title };
    }
    return undefined;
  });
  const playOnDevice = (
    next: NextOnDevice,
    /** When the sleep timer fires. Nothing starts after that. */
    deadline?: number,
  ) => ("index" in next ? playAt(next.index) : switchToSpoken(next.episode, deadline));
  /** Looks for it again, because the Queue or the Downloads can have changed since it was offered. */
  const playNextOnDevice = Effect.gen(function* () {
    const { player: now, playbackFailure } = store.getState();
    const item = playbackFailure?.item ?? now.item;
    const next = item && (yield* findNextOnDevice(item));
    yield* next ? playOnDevice(next) : play;
  });

  /**
   * Play from a headset, the lock screen or a car, where no offer can be seen. So where a Source can't be
   * reached, this goes on with the next that is Downloaded.
   */
  const playUnseen = Effect.gen(function* () {
    const { player: stopped, playbackFailure, sleepTimer } = store.getState();
    const item = playbackFailure?.item ?? stopped.item;
    if (stopped.status !== "failed" || playbackFailure?.reason !== "not-downloaded" || !item)
      return yield* play;
    const askedAt = yield* Clock.currentTimeMillis;
    let isBack: boolean | undefined;
    const answering = Effect.timeoutOption(askSource(item), silenceLimits.noticeable);
    yield* start(
      Effect.map(checking(answering), (answer) => {
        isBack = Option.isSome(answer) && answer.value?.reason !== "connection";
      }),
      true,
    );
    // A pause or something else took its place.
    if (isBack === undefined || store.getState().playbackFailure !== playbackFailure) return;
    const now = yield* Clock.currentTimeMillis;
    // A phone can sleep while it waits, and nothing may start much later.
    const isLate = now - askedAt > silenceLimits.neverStarted;
    const deadline = sleepTimer?.kind === "time" ? sleepTimer.deadline : Infinity;
    if (isLate || deadline <= now) return;
    if (isBack) return yield* play;
    const next = yield* findNextOnDevice(item);
    if (next) yield* playOnDevice(next, deadline);
  });

  /** One notice for whatever stopped it. Playing again takes that away. */
  const tellStopped = Effect.fnUntraced(function* (
    { medium, title }: PlaybackItem,
    reason: Extract<Notice, { type: "playback-stopped" }>["reason"],
    next?: NextOnDevice,
  ) {
    countBrokenAnew();
    if (!notices) return;
    // It has come back, however soon that is.
    yield* notices.clear(STOPPED);
    const goOn = next
      ? playNextOnDevice.pipe(
          Effect.catch((error) => logProblem("player.play-next-downloaded", { error })),
        )
      : play.pipe(Effect.catch((error) => logProblem("player.try-again", { error })));
    yield* notices.show({
      type: "playback-stopped",
      cause: STOPPED,
      reason,
      medium,
      title,
      // Signing in comes first.
      ...(reason === "sign-in-required" ? {} : { action: goOn }),
      ...(next && { next: next.title }),
    });
  });

  /** Stops where a Source can't be reached. docs/downloads.md */
  const stopAway = Effect.fnUntraced(function* (item: PlaybackItem, error: PlayerFailure) {
    const isMissingHere = error.reason === "not-downloaded" || (yield* isOnDevice(item)) === false;
    const reason = isMissingHere ? "not-downloaded" : error.reason;
    const next = isMissingHere ? yield* findNextOnDevice(item) : undefined;
    // Another item was chosen meanwhile, or this one was tried again.
    if (store.getState().playbackFailure !== error) return;
    fail(new PlayerFailure({ reason, item }));
    yield* tellStopped(item, reason, next);
  });

  /** Goes on with the Track after a broken one, or ends the Queue. */
  const skipBroken = Effect.fnUntraced(function* (
    item: PlaybackItem,
    index: number,
    isTimeToSleep: boolean,
  ) {
    const cause = causeOf(item);
    const before = brokenBefore?.cause === cause ? brokenBefore.inARow : [];
    const inARow = [...(brokenInARow.length > 0 ? brokenInARow : before), cause];
    if (inARow.length >= MOST_BROKEN) {
      for (const one of inARow) {
        toldBroken.delete(one);
        yield* notices?.clear(one) ?? Effect.void;
      }
      return yield* tellStopped(item, "several-broken");
    }
    brokenInARow = inARow;
    toldBroken.add(cause);
    yield* notices?.show({ type: "track-skipped", cause, title: item.title }) ?? Effect.void;
    const { queue = [], repeat } = store.getState();
    const next = index + 1 < queue.length ? index + 1 : repeat === "queue" ? 0 : undefined;
    if (next !== undefined)
      return yield* isTimeToSleep
        ? player.skipTo(next)
        : together(player.skipTo(next), player.play);
    yield* cancelSleepEnd;
    choose(orderAt(index), "ended");
    yield* keep();
    yield* player.pause;
  });

  /** Finds out whether the file or its Source is to blame, and skips a Track or stops. */
  const skipOrStop = Effect.fnUntraced(function* (
    error: PlayerFailure,
    item: PlaybackItem,
    log: (error: PlayerFailure) => Effect.Effect<void>,
  ) {
    const { player: failed, sleepTimer } = store.getState();
    const askedAt = yield* Clock.currentTimeMillis;
    const found = yield* checking(askSource(item)).pipe(Effect.onInterrupt(() => log(error)));
    // The account works, so only this file was refused.
    const ownReason = error.reason === "sign-in-required" ? "unavailable" : error.reason;
    const reason = found?.reason ?? ownReason;
    const { detail } = error;
    const cause =
      reason === error.reason
        ? error
        : new PlayerFailure({ reason, item, ...(detail && { detail }) });
    yield* log(cause);
    const { player: now, queue } = store.getState();
    // Another item was chosen meanwhile, or this one was tried again.
    if (now.status !== "failed" || now.item !== failed.item) return;
    // A change to the Queue makes its items anew.
    const index = items?.findIndex((one, at) => at >= now.index && one.id === item.id) ?? -1;
    const answeredAtTime = yield* Clock.currentTimeMillis;
    // A phone can sleep while it waits, and nothing may start much later.
    const isLate = answeredAtTime - askedAt > silenceLimits.neverStarted;
    if (!found && queue && index >= 0 && !isLate) {
      // The player drops the timer when its time has come, or when it goes to another Track.
      const isTimeToSleep =
        sleepTimer !== undefined &&
        (sleepTimer.kind === "time"
          ? sleepTimer.deadline <= answeredAtTime
          : store.getState().sleepTimer !== undefined);
      return yield* skipBroken(item, index, isTimeToSleep);
    }
    fail(cause);
    yield* reason === "connection" ? stopAway(item, cause) : tellStopped(item, reason);
  });

  /** Decides what comes of it when the player gave up. docs/failures-and-diagnostics.md#playback-stops */
  const followFailure = Effect.fnUntraced(function* (
    error: PlayerFailure,
    log: (error: PlayerFailure) => Effect.Effect<void>,
  ) {
    fail(error);
    const { player: now } = store.getState();
    const item = error.item ?? now.item;
    // One that only failed to load while paused is looked into when the listener plays it.
    if (!item || !items?.includes(item) || now.status !== "failed" || !wasCutOff)
      return yield* log(error);
    const isAway = isOutOfReach(error);
    if (isAway) yield* log(error);
    // The player must be heard meanwhile, so nobody waits for it.
    const work = isAway
      ? stopAway(item, error)
      : Effect.ignore(start(skipOrStop(error, item, log)), { log: false });
    yield* Effect.forkIn(work, scope, { startImmediately: true });
  });

  /** Something is heard, so what was wrong with it is over. */
  const forgetBroken = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    if (
      !isPlaying({ player: now }) ||
      now.item !== previous.item ||
      now.positionRevision !== previous.positionRevision ||
      now.positionSeconds <= previous.positionSeconds
    )
      return;
    if (now.item?.medium !== "music") return;
    const cause = causeOf(now.item);
    if (brokenInARow.length > 0 || brokenBefore?.cause !== cause)
      brokenBefore = { cause, inARow: brokenInARow };
    brokenInARow = [];
    if (toldBroken.delete(cause)) yield* notices?.clear(cause) ?? Effect.void;
  });

  // Also when something else takes its place.
  if (notices)
    yield* changesOf(store, (state) => state.playbackFailure === undefined).pipe(
      Stream.changes,
      Stream.runForEach(() =>
        store.getState().playbackFailure === undefined ? notices.clear(STOPPED) : Effect.void,
      ),
      Effect.forkScoped({ startImmediately: true }),
    );

  const setSleepTimer = Effect.fnUntraced(function* (choice: SleepTimerChoice) {
    if (choice === "off") return yield* player.setSleepTimer(undefined);
    const now = yield* here;
    const { item } = now;
    if (!item || now.status === "ended") return yield* invalidPosition;
    if (typeof choice === "number") {
      if (!sleepMinutesAllowed(choice)) return yield* invalidPosition;
      const deadline = (yield* Clock.currentTimeMillis) + choice * 60_000;
      return yield* player.setSleepTimer({ kind: "time", deadline });
    }
    const { book } = store.getState();
    if (sleepTimerEnd(book, now) !== choice) return yield* invalidPosition;
    const nextChapter =
      choice === "chapter"
        ? book?.chapters.find(({ startSeconds }) => startSeconds > now.positionSeconds)
        : undefined;
    yield* player.setSleepTimer({
      kind: choice,
      item,
      positionSeconds: nextChapter?.startSeconds ?? item.durationSeconds,
    });
  });

  const showSleepTimer = Effect.fnUntraced(function* (sleepTimer: SleepTimer | undefined) {
    yield* FiberHandle.clear(sleepCountdown);
    if (sleepTimer?.kind !== "time") {
      store.setState({ sleepTimer, sleepTimeLeft: undefined });
      return;
    }
    yield* FiberHandle.run(
      sleepCountdown,
      Effect.gen(function* () {
        while (true) {
          const left = Math.max(0, sleepTimer.deadline - (yield* Clock.currentTimeMillis));
          store.setState({ sleepTimer, sleepTimeLeft: Math.ceil(left / 1000) });
          if (left === 0) return;
          yield* Effect.sleep(left % 1000 || 1000);
        }
      }),
      { startImmediately: true },
    );
  });

  const isCurrentSpoken = (item: SpokenItem) => {
    const current = currentSpoken(store.getState());
    return current !== undefined && isSameItem(mediaOf(current), item);
  };

  /** Parks the Queue, or keeps the Place in the current Book or Episode, before another one takes over. */
  const parkForSpoken = Effect.gen(function* () {
    yield* refreshPlace;
    // The Queue stays the device's own, at its Place.
    const queue = toKeep();
    if (queue) {
      yield* save(queue);
      const rest = withoutLeaving(queue);
      heldBack = rest.tracks.length > 0 ? rest : undefined;
    }
    yield* leaveSpoken;
    if (device) yield* device.notices.clear("queue-replaced");
  });

  /** Plays another Book or Episode than the current one. */
  const switchToSpoken = (
    spoken: Spoken,
    /** When the sleep timer fires. Nothing starts after that. */
    deadline = Infinity,
  ) =>
    start(
      Effect.gen(function* () {
        // What is current plays on until the answer, so its Place is only known after it.
        const reading = readProgressOf(mediaOf(spoken));
        const read = yield* isPlaying(store.getState()) ? reading : checking(reading);
        if ((yield* Clock.currentTimeMillis) >= deadline) return;
        yield* parkForSpoken;
        yield* startSpoken(spoken, read);
      }),
    );

  /** Plays a Book or an Episode from where it was left here, although the server has another Place. */
  const resumeFromDevice = Effect.fnUntraced(function* (item: SpokenItem) {
    yield* FiberHandle.awaitEmpty(finding);
    const forAccount = spokenOwner;
    const place = placeFor(item);
    const current = currentSpoken(store.getState());
    const spoken = findSpoken(item) ?? (isCurrentSpoken(item) ? current : undefined);
    if (!place || !spoken || !forAccount)
      return yield* new PlayerFailure({ reason: "unavailable" });
    // A second tap comes after the offer has gone.
    if (!place.unsettled) return;
    if (place.finished) return yield* markFinished(item, true);
    yield* start(
      Effect.gen(function* () {
        const reading = readProgressOf(place.item);
        const read = yield* isPlaying(store.getState()) ? reading : checking(reading);
        if (!spokenOwner || !isSameAccount(spokenOwner, forAccount))
          return yield* new PlayerFailure({ reason: "unavailable" });
        yield* parkForSpoken;
        yield* progressSync?.claim(item) ?? Effect.void;
        // It is the latest now. When it was left still says how far to go back.
        putPlace(
          place.item,
          {
            positionSeconds: place.positionSeconds,
            ...(Option.isSome(read) && knownOf(read.value, read)),
          },
          { durationSeconds: spoken.durationSeconds, isPlayed: true },
        );
        yield* startSpoken(spoken, read, place.positionSeconds);
      }),
    );
  });

  const stopCarryingOn = Effect.sync(() => {
    isCarryingOn = false;
    showOffers();
  });
  /** Goes on with the next Episode by itself. The player must be heard meanwhile, so nobody waits for it. */
  const playFollowing = Effect.fnUntraced(function* (episode: EpisodeInShow) {
    const { sleepTimer } = store.getState();
    yield* switchToSpoken(
      episode,
      sleepTimer?.kind === "time" ? sleepTimer.deadline : undefined,
    ).pipe(
      Effect.catch(failLater),
      Effect.ensuring(stopCarryingOn),
      Effect.forkIn(scope, { startImmediately: true }),
    );
  });

  /** Plays the Track at a position in the Queue from its start. */
  const playAt = Effect.fnUntraced(function* (index: number) {
    const { queue } = store.getState();
    if (!queue?.[index]) return yield* invalidPosition;
    if (yield* isSecondTap("recent-queue")) return;
    // The listener chose from this Queue, so it doesn't give way.
    settleChange();
    countBrokenAnew();
    if (!isWaiting()) {
      yield* FiberHandle.clear(starting);
      return yield* together(player.skipTo(index), player.play);
    }
    if (index !== store.getState().player.index) {
      pass = undefined;
      yield* cancelSleepEnd;
    }
    showPlayer({ status: "playing", index, item: items?.[index], positionSeconds: 0 });
    yield* keep();
    yield* start(playQueue);
  });

  const resumeParkedQueue = Effect.gen(function* () {
    yield* refreshPlace;
    const queue = parkedQueue();
    if (!queue) return;
    yield* leaveSpokenForMusic;
    heldBack = undefined;
    showKept({ ...queue, ended: false });
    yield* start(Effect.andThen(checkQueue, playQueue));
  });

  /** Its Queue becomes a Recent Queue, which keeps its Place on this device. */
  const dismissParkedQueue = Effect.gen(function* () {
    const queue = parkedQueue();
    if (!queue) return;
    yield* setAside;
    showRecent();
    showParked();
    yield* save({ ...emptyQueue, owner: queue.owner });
  });

  /** Notices a completion elsewhere while it is paused, so a short resume can stay instant. */
  const checkPausedSpoken = Effect.fnUntraced(function* (spoken: Spoken) {
    const item = mediaOf(spoken);
    const forAccount = spokenOwner;
    const progress = Option.getOrUndefined(yield* readProgressOf(item));
    if (
      !progress?.finished ||
      !forAccount ||
      !spokenOwner ||
      !isSameAccount(forAccount, spokenOwner)
    )
      return;
    if (
      currentSpoken(store.getState()) !== spoken ||
      store.getState().player.status !== "paused" ||
      Option.isSome(FiberHandle.getUnsafe(starting))
    )
      return;
    const place = placeFor(item);
    if (!goesOnFrom(spoken, place, progress).finished) return;
    yield* leaveUpNext(item);
    // An unsent Place stays available on the device for recovery.
    if (place?.unsettled) return;
    if (place?.pending) return yield* spokenDevice?.refreshProgress ?? Effect.void;
    spokenStart = undefined;
    unheard = undefined;
    putPlace(item, {
      positionSeconds: spoken.durationSeconds,
      finished: true,
      slept: false,
      serverTime: progress.updatedAt,
    });
    yield* savePlaces;
    if (
      currentSpoken(store.getState()) === spoken &&
      store.getState().player.status === "paused" &&
      Option.isNone(FiberHandle.getUnsafe(starting))
    )
      chooseSpoken(spoken, "ended", spoken.durationSeconds);
  });

  if (progressSync) {
    const paused = (state: ListeningState) =>
      state.player.status === "paused" ? currentSpoken(state) : undefined;
    yield* Stream.concat(Stream.succeed(paused(store.getState())), changesOf(store, paused)).pipe(
      Stream.changes,
      Stream.switchMap((spoken) =>
        spoken
          ? Stream.fromEffectDrain(
              Effect.forever(Effect.andThen(checkPausedSpoken(spoken), Effect.sleep("15 seconds"))),
            )
          : Stream.empty,
      ),
      Stream.runDrain,
      Effect.forkScoped,
    );
  }

  /** A new Queue, which plays at once. */
  const playNew = Effect.fnUntraced(function* (
    queue: QueueOrder,
    list: ReadonlyArray<Track>,
    /** The Track that was tapped, if it was one. */
    tapped?: number,
  ) {
    // It would replace the Queue that the first tap made, and Undo would bring back that one.
    if ((yield* isSoon) && lastTap?.on === list && lastTap.index === tapped) return;
    yield* noteTap(list, tapped);
    countBrokenAnew();
    // The one from before a restart must be there to be kept.
    yield* FiberHandle.awaitEmpty(finding);
    yield* replaceQueue(queue);
  });

  // Use the last real player event. The visible Place can change ahead of the player, as on a seek.
  const countPlay = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    const before = previous;
    previous = now;
    const { item } = now;
    const playsFor = musicAccount();
    // A Track that repeats goes back to its start by itself, without a seek. Its index can change
    // while it plays, because the Queue can.
    const isRepeated =
      item !== undefined &&
      now.positionRevision === before.positionRevision &&
      before.positionSeconds - now.positionSeconds > item.durationSeconds / 2;
    if (item !== before.item || isRepeated || before.status === "ended") pass = undefined;
    if (
      !device?.plays ||
      !playsFor ||
      !owner ||
      !isSameAccount(playsFor, owner) ||
      item?.medium !== "music" ||
      !(item.durationSeconds > 0) ||
      pass?.playedAt !== undefined ||
      item !== before.item ||
      now.positionRevision !== before.positionRevision ||
      (before.status !== "playing" && before.status !== "reconnecting")
    )
      return;

    const elapsed = now.positionSeconds - before.positionSeconds;
    if (elapsed <= 0) return;
    if (!pass) {
      pass = { id: yield* makeId, seconds: 0 };
    }
    const seconds = pass.seconds + elapsed;
    pass = { ...pass, seconds };
    if (seconds + 0.000001 < Math.min(item.durationSeconds / 2, 240)) return;
    const playedAt = yield* Clock.currentTimeMillis;
    const { id } = pass;
    pass = { ...pass, playedAt };
    const saving = toKeep();
    // Give a resumed Queue the same play identity even if the app is killed just after enqueuing.
    const savePass = kept && saving ? Effect.ignore(kept.save(toSave(saving))) : Effect.void;
    yield* Effect.forkIn(
      Effect.andThen(savePass, device.plays.record(playsFor, item, playedAt, id)),
      scope,
      {
        startImmediately: true,
      },
    );
  });

  const markFinished = Effect.fnUntraced(
    function* (item: SpokenItem, finished: boolean) {
      yield* FiberHandle.awaitEmpty(finding);
      const forAccount = spokenOwner;
      const isCurrent = () => isCurrentSpoken(item);
      const spoken =
        findSpoken(item) ?? (isCurrent() ? currentSpoken(store.getState()) : undefined);
      if (!spoken || !forAccount || !places)
        return yield* new PlayerFailure({ reason: "unavailable" });
      const media = mediaOf(spoken);
      const before = placeFor(item)?.serverTime;
      const read = yield* readProgressOf(media);
      if (!spokenOwner || !isSameAccount(spokenOwner, forAccount))
        return yield* new PlayerFailure({ reason: "unavailable" });
      const positionSeconds = finished ? spoken.durationSeconds : 0;
      const leftAt = yield* Clock.currentTimeMillis;
      let next: EpisodeInShow | undefined;
      // It ended by itself meanwhile, and the next one is on its way.
      const isGoingOn = finished && isCarryingOn && store.getState().player.status === "ended";
      if (isCurrent() && !isGoingOn) {
        const { episode } = store.getState();
        if (finished && episode && isPlaying(store.getState())) next = episodeAfter(episode);
        isCarryingOn = next !== undefined;
        yield* FiberHandle.clear(starting);
        yield* player.pause;
      }
      if (!spokenOwner || !isSameAccount(spokenOwner, forAccount))
        return yield* new PlayerFailure({ reason: "unavailable" });
      if (isCurrent() && !isGoingOn) {
        chooseSpoken(spoken, finished ? "ended" : "paused", positionSeconds);
        unheard = { from: positionSeconds, to: positionSeconds };
        spokenStart = undefined;
        yield* forgetWayBack;
      }
      const place = placeFor(item);
      const progress = Option.getOrElse(read, () => serverProgress(item));
      if (finished) yield* leaveUpNext(item);
      putPlace(
        media,
        {
          finished,
          slept: false,
          positionSeconds,
          leftAt,
          ...(place?.serverTime === before ? knownOf(progress, read) : {}),
          // Only playing it brings it back.
          ...(isDismissed(place, progress, spokenClockAhead) ? { dismissed: { at: leftAt } } : {}),
        },
        { durationSeconds: spoken.durationSeconds },
      );
      yield* places.save.pipe(
        Effect.mapError(() => new PlayerFailure({ reason: "unavailable" })),
        Effect.ensuring(progressSync?.signal ?? Effect.void),
      );
      yield* spokenDevice?.notices.clear("completion-unsaved") ?? Effect.void;
      // Unless something else was played, or the same one again.
      if (next && isCurrent() && store.getState().player.status === "ended")
        yield* playFollowing(next);
      else if (next) yield* stopCarryingOn;
    },
    // One that is already on its way says so itself.
    Effect.onError(() =>
      Option.isSome(FiberHandle.getUnsafe(starting)) ? Effect.void : stopCarryingOn,
    ),
    Effect.tapError(
      () => spokenDevice?.notices.show({ type: "completion-unsaved" }) ?? Effect.void,
    ),
  );

  // Last, because it uses all of the above. Before the Queue, because that can be Parked. At once, because a
  // headset may have started the app.
  if (spokenDevice) {
    const status = spokenDevice.connection.getState();
    const { source, remembered } = status;
    if (!source && remembered && places && spokenDevice.reportPending) {
      yield* places.read;
      reportWaiting(remembered);
    }
    yield* followSpokenAccount(openAccountOf(status));
    yield* accountChangesOf(spokenDevice.connection).pipe(
      Stream.runForEach(followSpokenAccount),
      Effect.forkScoped,
    );
  }
  if (device) {
    yield* followAccount(openAccountOf(device.connection.getState()));
    yield* accountChangesOf(device.connection).pipe(
      Stream.runForEach(followAccount),
      Effect.forkScoped,
    );
  }

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    retryProgress: progressSync?.signal ?? Effect.void,
    failCommand,
    playUnseen,
    followFailure,
    lookElsewhere,
    retryQueue: shared?.retry ?? Effect.void,
    /** After a command that changes neither the Queue nor whether it plays, which it notices by itself. */
    takeOver: Effect.suspend(() => {
      const spoken = isPlaying(store.getState()) ? currentSpoken(store.getState()) : undefined;
      if (spoken) return progressSync?.claim(mediaOf(spoken)) ?? Effect.void;
      return shared?.takeOver ?? Effect.void;
    }),
    /** Before a pause by the listener. */
    takeOverOnStop: shared?.takeOverOnStop ?? Effect.void,
    showSleepTimer,
    /** Hears what the player says it does. */
    follow: (state: PlayerSnapshot) =>
      Effect.gen(function* () {
        // The player may still talk about the list before.
        if (items && (!state.item || items[state.index] !== state.item)) return;
        const { episode, player: before } = store.getState();
        const hasEnded = state.status === "ended" && before.status !== "ended";
        // Moved to its end while it was paused, nothing plays by itself.
        const next =
          hasEnded && episode && isPlaying({ player: before }) ? episodeAfter(episode) : undefined;
        // Before its Place is saved. If the app is killed in between, it only ends once more.
        if (hasEnded && episode) yield* leaveUpNext(mediaOf(episode));
        if (hasEnded) isCarryingOn = next !== undefined;
        // The system can also resume it, such as after a call.
        if (isPlaying({ player: state })) {
          hasPlayed = true;
          queueChange = undefined;
          unheardHere = undefined;
          outdoOthers();
          const spoken = currentSpoken(store.getState());
          if (spoken && !isPlaying({ player: before }))
            yield* progressSync?.claim(mediaOf(spoken)) ?? Effect.void;
        }
        if (state.status === "failed" && before.status !== "failed")
          wasCutOff = isPlaying({ player: before });
        store.setState({
          player: state,
          ...(state.status !== "failed" ? { playbackFailure: undefined } : {}),
        });
        if (store.getState().queue && isPlaying({ player: state }))
          queueLeftAt = queueUsedAt = yield* Clock.currentTimeMillis;
        yield* forgetBroken(state);
        yield* countWayBack(state);
        yield* countPlay(state);
        yield* keep();
        if (next) yield* playFollowing(next);
        const isOther = state.item !== undefined && !leavingTracks.has(state.item.id);
        const isOver = state.status === "paused" || state.status === "ended";
        if (leavingTracks.size > 0 && (isOther || isOver)) yield* leaveQueue();
        if (leavingSpoken && state.status === "paused") yield* leaveGoneSpoken;
        if (!items || !outdated || state.item === outdated || state.status === "ended") return;
        // It gets its new gain now, for when it comes again.
        outdated = undefined;
        yield* Effect.ignore(change((queue) => queue));
      }),
    commands: {
      /** Makes a list the Queue and plays it, from the first Track or another one. */
      playTracks: (tracks: ReadonlyArray<Track>, index = 0) =>
        !tracks[index]
          ? invalidPosition
          : playNew(
              tracks.length <= MOST_TRACKS
                ? { tracks, index, unshuffled: undefined }
                : {
                    tracks: tracks.slice(index, index + MOST_TRACKS),
                    index: 0,
                    unshuffled: undefined,
                  },
              tracks,
              index,
            ),
      /** Makes a list the Queue in a random order, and plays it. */
      playShuffled: Effect.fnUntraced(function* (tracks: ReadonlyArray<Track>) {
        const [first, ...others] = yield* Random.shuffle(tracks.keys());
        if (first === undefined) return yield* invalidPosition;
        const queue = { tracks, index: first, unshuffled: undefined };
        yield* playNew(shuffleTracks(queue, others), tracks);
      }),
      /** Plays a Recent Queue from its Place. */
      resumeQueue: Effect.fnUntraced(function* (id: string) {
        const recent = store.getState().recentQueues.find((queue) => queue.id === id);
        if (!recent || (yield* isSecondTap("recent-queue"))) return;
        yield* noteTap("recent-queue");
        yield* bringBack(recent);
      }),
      /** Loads a list that isn't kept. Development pages can supply their own test files. */
      prepare: (
        list: ReadonlyArray<PlaybackItem>,
        from: PlaybackStart,
        testFiles?: PlaybackPlan["resolve"],
      ) => Effect.andThen(stopStarting, playList({ items: list, start: from }, testFiles)),
      play,
      setSleepTimer,
      playSpoken,
      resumeFromDevice,
      /**
       * Goes on with something from a row that mixes them. It leaves the row, so a double tap would hit the
       * next one, or a Parked Medium that has come.
       */
      pickUp: Effect.fnUntraced(function* ({
        kind,
        id,
      }: {
        readonly kind: "queue" | SpokenItem["kind"];
        readonly id: string;
      }) {
        if (yield* isSecondTap("resume")) return;
        yield* noteTap("resume");
        if (kind !== "queue") return yield* playSpoken({ kind, id });
        const recent = store.getState().recentQueues.find((queue) => queue.id === id);
        if (recent) yield* bringBack(recent);
      }),
      /** Goes on with a Parked Medium or an offer, at its Place and speed. Whatever is current is Parked. */
      resume: Effect.fnUntraced(function* (medium: Medium) {
        const parked = yield* tapParked("resume", medium);
        if (!parked) return;
        if (parked.medium === "music") return yield* resumeParkedQueue;
        const spoken = parkedSpoken(parked);
        // The library can have a newer one than was kept, or not be there yet.
        yield* switchToSpoken(findSpoken(mediaOf(spoken)) ?? spoken);
      }),
      /**
       * Stops offering a Parked Medium, and keeps its Place. What is current stays as it is. Says whether it
       * did, because the second tap of a double tap doesn't count.
       */
      dismiss: Effect.fnUntraced(function* (medium: Medium) {
        const parked = yield* tapParked("dismiss", medium);
        if (!parked) return false;
        if (parked.medium === "music") {
          yield* dismissParkedQueue;
          return true;
        }
        const spoken = parkedSpoken(parked);
        putPlace(mediaOf(spoken), { dismissed: { at: yield* Clock.currentTimeMillis } });
        yield* savePlaces;
        return true;
      }),
      markFinished,
      setShowSpeed,
      setAutoPlay,
      goToChapter,
      /** Captures the spot before the listener types a title or playback moves on. */
      bookmarkPosition: Effect.gen(function* () {
        const { book } = store.getState();
        const { item, positionSeconds } = yield* here;
        if (
          !book ||
          store.getState().book !== book ||
          item?.id !== book.id ||
          item.medium !== "audiobook"
        )
          return undefined;
        const index = chapterAt(book, positionSeconds);
        const chapter = book.chapters[index];
        return {
          bookId: book.id,
          positionSeconds,
          ...(chapter && { chapter: { title: chapter.title, number: index + 1 } }),
        };
      }),
      goToBookmark: Effect.fnUntraced(function* (bookId: string, positionSeconds: number) {
        const { book } = store.getState();
        if (book?.id !== bookId) return;
        if (!(positionSeconds >= 0 && positionSeconds <= book.durationSeconds))
          return yield* invalidPosition;
        yield* goTo(positionSeconds, bookId);
      }),
      /** Goes to the start of the Chapter before or after the current one. */
      skipChapter: Effect.fnUntraced(function* (step: -1 | 1) {
        const { positionSeconds } = yield* here;
        const { book } = store.getState();
        if (!book) return;
        const chapter = book.chapters[chapterAt(book, positionSeconds) + step];
        if (chapter) yield* goTo(chapter.startSeconds);
        else if (step === -1) yield* goTo(0);
      }),
      pause: Effect.gen(function* () {
        yield* FiberHandle.clear(starting);
        if (isWaiting()) showPlayer({ status: "paused" });
        yield* player.pause;
      }),
      /**
       * Never starts playback. Without a Queue, it makes one that is paused at its first Track. Gives how
       * many Tracks still fitted.
       */
      add: Effect.fnUntraced(function* (added: ReadonlyArray<Track>, where: AddedWhere) {
        yield* FiberHandle.awaitEmpty(finding);
        if (added.length === 0) return 0;
        const spoken = currentSpoken(store.getState());
        const queue = spoken ? parkedQueue()?.tracks : store.getState().queue;
        const fitting = added.slice(0, MOST_TRACKS - (queue?.length ?? 0));
        const leftOut = added.length - fitting.length;
        if (device && leftOut > 0) yield* device.notices.show({ type: "queue-full", leftOut });
        if (fitting.length === 0) return 0;
        if (spoken) {
          yield* addToParked(fitting, where);
          return fitting.length;
        }
        if (queue) {
          yield* change((before) => addTracks(before, fitting, where), queue.length);
          return fitting.length;
        }
        yield* setAside;
        owner = musicAccount();
        queueLeftAt = undefined;
        queueChange = yield* noteChange;
        choose({ tracks: fitting, index: 0, unshuffled: undefined }, "paused", { repeat: "off" });
        yield* keep();
        return fitting.length;
      }),
      /** Moves the Track at `from` to `to`, or to right after the current one. Gives where it is then. */
      move: Effect.fnUntraced(function* (from: number, to: number | "next") {
        if (!store.getState().queue?.[from]) return undefined;
        const queue = yield* change((before) => moveTrack(before, from, to));
        return queue && (to === "next" ? queue.index + 1 : to);
      }),
      toggleShuffle: Effect.gen(function* () {
        const random = yield* Random.shuffle(store.getState().queue?.keys() ?? []);
        yield* change((queue) =>
          queue.unshuffled ? unshuffleTracks(queue) : shuffleTracks(queue, random),
        );
      }),
      /** From off to the Queue, to the Track, and back to off. */
      stepRepeat: Effect.gen(function* () {
        if (!store.getState().queue) return;
        const repeat = nextRepeat[store.getState().repeat];
        store.setState({ repeat });
        yield* keep();
        if (isLoaded) yield* player.setRepeat(repeat);
      }),
      /** Removing the current Track goes on with the one after it. */
      remove: Effect.fnUntraced(function* (at: number) {
        const { queue } = store.getState();
        const now = yield* here;
        if (!queue?.[at]) return;
        if (queue.length === 1) return yield* empty;
        if (at === now.index && now.status !== "ended") yield* removeCurrent(now);
        else yield* change((before) => removeTrack(before, at));
      }),
      playAt,
      /** Goes to the start of the first Track from there, and nowhere from the last, unless it repeats. */
      skip: Effect.fnUntraced(function* (step: -1 | 1) {
        const now = yield* here;
        const { queue, repeat } = store.getState();
        if (currentSpoken(store.getState())) return;
        const isWrapping = repeat === "queue" && now.index + step === queue?.length;
        const index = isWrapping ? 0 : now.index + step;
        if (!now.item || (queue && index >= queue.length)) return;
        if (index < 0) return yield* seek(0);
        countBrokenAnew();
        if (!isWaiting()) return yield* player.skipTo(index);
        yield* cancelSleepEnd;
        pass = undefined;
        unheardHere = undefined;
        queueUsedAt = yield* Clock.currentTimeMillis;
        const status = now.status === "ended" ? "paused" : now.status;
        showPlayer({ status, index, item: items?.[index], positionSeconds: 0 });
        yield* keep();
      }),
      seek,
      jump: Effect.fnUntraced(function* (seconds: number) {
        const { item, positionSeconds } = yield* here;
        if (item)
          yield* seek(Math.min(item.durationSeconds, Math.max(0, positionSeconds + seconds)));
      }),
      setSpeed,
      stepSpeed: Effect.suspend(() => setSpeed(nextSpeed(store.getState().player.speed))),
    },
  };
});
