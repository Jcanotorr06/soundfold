import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Random from "effect/Random";
import * as Stream from "effect/Stream";
import { createStore } from "zustand/vanilla";
import { toMusicItem } from "./album-items.ts";
import {
  type KeptQueue,
  makeId,
  MusicOnDevice,
  type MusicOnDeviceService,
  openKeptQueue,
  type RecentQueue,
  type TrackListening,
} from "./music-queue.ts";
import {
  idlePlayer,
  type PlaybackItem,
  type PlaybackPlan,
  type PlaybackStart,
  Player,
  PlayerFailure,
  type PlayerSnapshot,
  type Repeat,
} from "./player.ts";
import { accountsOf, isSameAccount, type SourceDetails } from "./source-connection.ts";
import {
  type AddedWhere,
  addTracks,
  MOST_TRACKS,
  moveTrack,
  type QueueOrder,
  removeTrack,
  shuffleTracks,
  unshuffleTracks,
} from "./queue-order.ts";
import { queueGainsDb, type ReplayGain } from "./replay-gain.ts";
import type { Track } from "./sources.ts";

export interface LastListeningService {
  /**
   * What Play carries on with while nothing is loaded, as after Android closed the app. Nothing is
   * heard before this answers, so it can first look for a newer Place. It must answer in about a
   * second. Without an answer, Play carries on with the Queue kept on the device.
   * docs/listening.md#checking-for-a-newer-place
   */
  readonly find: Effect.Effect<Pick<PlaybackPlan, "items" | "start"> | undefined>;
}

export const LastListening = Context.Service<LastListeningService>("@soundfold/core/LastListening");

export type ListeningState = {
  /** What is played and where. A Queue that was found again shows as paused before a player has it. */
  readonly player: PlayerSnapshot;
  /** The Tracks of the Queue. `player.index` is the current one. */
  readonly queue: ReadonlyArray<Track> | undefined;
  /** Both belong to the Queue, and stay on this device. */
  readonly shuffled: boolean;
  readonly repeat: Repeat;
  /** What other Queues replaced, the latest first. */
  readonly recentQueues: ReadonlyArray<RecentQueue>;
  readonly playbackFailure: PlayerFailure | undefined;
};

/** The current Track of the Queue, or nothing while there is no Queue. */
export const currentTrack = ({ queue, player }: ListeningState) => queue?.[player.index];

/** Whether Next has nowhere to go. */
export const isLastTrack = ({ queue, player, repeat }: ListeningState) =>
  queue === undefined || (repeat !== "queue" && player.index + 1 >= queue.length);

/** Whether something is meant to be heard, also while the connection is down. */
export const isPlaying = ({ player: { status } }: Pick<ListeningState, "player">) =>
  status === "playing" || status === "reconnecting";

/** How much of the current item is behind its Place, from 0 to 1. */
export const playedShare = ({
  player: { positionSeconds, item },
}: Pick<ListeningState, "player">) =>
  item?.durationSeconds ? Math.min(1, positionSeconds / item.durationSeconds) : 0;

/** While something plays, its Place is saved each time it has moved this far. */
const SAVE_EVERY_SECONDS = 5;
/** A cover for the lock screen isn't worth a longer silence. */
const COVER_WAIT = "500 millis";

/** A second tap this soon belongs to the first. It is how long Windows waits for a double-click. */
const DOUBLE_TAP_MILLIS = 500;

const beginning: PlaybackStart = { index: 0, positionSeconds: 0 };

const nextRepeat: Record<Repeat, Repeat> = { off: "queue", queue: "track", track: "off" };

/** Gives the player its commands in this order. None waits for the one before. */
const together = (...commands: ReadonlyArray<Effect.Effect<void, PlayerFailure>>) =>
  Effect.all(commands, { concurrency: "unbounded", discard: true });

/** Plays the Queue or another list, and keeps the Queue and its Place. docs/listening.md */
export const startListening = Effect.fnUntraced(function* (resolve: PlaybackPlan["resolve"]) {
  const scope = yield* Effect.scope;
  const player = yield* Player;
  const lastListening = Option.getOrUndefined(yield* Effect.serviceOption(LastListening));
  const device = Option.getOrUndefined(yield* Effect.serviceOption(MusicOnDevice));
  const kept = device && (yield* openKeptQueue(device.storage));
  /** Gets ready to play, until a pause or another list. */
  const starting = yield* FiberHandle.make<void, PlayerFailure>();
  /** Looks for the Queue that an earlier run kept. */
  const finding = yield* FiberHandle.make<void, never>();
  const initial = yield* player.snapshot;
  const store = createStore<ListeningState>(() => ({
    player: initial,
    queue: undefined,
    shuffled: false,
    repeat: "off",
    recentQueues: [],
    playbackFailure: undefined,
  }));

  /** The Queue's items, or undefined while the player has a list that isn't the Queue. */
  let items: ReadonlyArray<PlaybackItem> | undefined;
  /** Whether the player has the Queue already. Until then, its Place is only in the state. */
  let isLoaded = false;
  let unshuffled: QueueOrder["unshuffled"];
  /** The item that is heard with a gain from before a change. */
  let outdated: PlaybackItem | undefined;
  let owner: SourceDetails | undefined;
  let account: SourceDetails | undefined;
  /** Another account's Queue, still kept as the device's own until something is played here. */
  let leftBehind: KeptQueue | undefined;
  let pass: TrackListening | undefined;
  let previous = initial;
  /** What was last given to storage. */
  let lastKept: KeptQueue | undefined;

  const isWaiting = () => items !== undefined && !isLoaded;
  const showPlayer = (change: Partial<PlayerSnapshot>) =>
    store.setState((state) => ({ player: { ...state.player, ...change } }));

  const fail = (error: PlayerFailure) => store.setState({ playbackFailure: error });

  const invalidPosition = Effect.fail(new PlayerFailure({ reason: "invalid-position" }));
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
      ...(now.status === "ended" || !pass ? {} : { listening: pass }),
    };
  }

  const save = (next: KeptQueue) =>
    Effect.suspend(() => {
      if (!kept) return Effect.void;
      lastKept = next;
      const saving = Effect.catch(kept.save(next), () => {
        // So that the next change is saved, however small it is.
        if (lastKept === next) lastKept = undefined;
        return Effect.logError("queue.save");
      });
      return Effect.asVoid(Effect.forkIn(saving, scope, { startImmediately: true }));
    });

  /** Saves the Queue if enough has changed, without making anyone wait. */
  const keep = (afterSeek = false) =>
    Effect.suspend(() => {
      const next = toKeep();
      if (!next) return Effect.void;
      if (
        lastKept?.tracks === next.tracks &&
        lastKept.repeat === next.repeat &&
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
    status: "paused" | "playing",
    {
      positionSeconds = 0,
      repeat = store.getState().repeat,
    }: { readonly positionSeconds?: number; readonly repeat?: Repeat } = {},
  ) {
    const { index } = queue;
    const item = show(queue)[index];
    pass = undefined;
    isLoaded = false;
    store.setState({
      repeat,
      player: { ...idlePlayer, status, index, item, positionSeconds },
      playbackFailure: undefined,
    });
  }

  const awaitCover = (track: Track | undefined) =>
    !device || track?.coverId === undefined || device.covers.shown(track.coverId) !== undefined
      ? Effect.void
      : Effect.asVoid(Effect.timeoutOption(device.covers.load(track.coverId), COVER_WAIT));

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

  /** Plays the Queue from its Place. It may change while this waits for the cover. */
  const playQueue = Effect.gen(function* () {
    const { queue: tracks, player: before } = store.getState();
    if (!tracks) return;
    showPlayer({ status: "playing" });
    yield* awaitCover(tracks[before.index]);
    // Playing doesn't wait for the list to load. A browser wants to hear soon after the tap, and the
    // player shows "Reconnecting…" by itself.
    yield* together(loadQueue, player.play);
  });

  const dropQueue = Effect.gen(function* () {
    yield* FiberHandle.clear(starting);
    items = [];
    pass = undefined;
    isLoaded = false;
    unshuffled = undefined;
    store.setState({
      queue: undefined,
      shuffled: false,
      repeat: "off",
      player: idlePlayer,
      playbackFailure: undefined,
    });
    yield* Effect.ignore(player.pause);
  });

  /** Leaves no Queue, also after a restart. */
  const empty = Effect.gen(function* () {
    yield* dropQueue;
    if (!owner) return;
    yield* save({ owner, tracks: [], unshuffled: undefined, repeat: "off", place: beginning });
  });

  /** Another account's Recent Queues stay on the device unseen. */
  const showRecent = () =>
    store.setState({
      recentQueues:
        kept?.recent().filter((recent) => account && isSameAccount(recent.owner, account)) ?? [],
    });

  /** Makes the Queue a Recent Queue, before another one takes over. */
  const setAside = Effect.gen(function* () {
    const replaced = toKeep() ?? leftBehind;
    leftBehind = undefined;
    return replaced && (yield* kept?.setAside(replaced) ?? Effect.undefined);
  });

  /** Puts another Queue in place of the current one, which becomes a Recent Queue. */
  const replaceQueue = Effect.fnUntraced(function* (
    queue: QueueOrder,
    /** The Recent Queue that it was. */
    broughtBack?: RecentQueue,
    /** For an Undo, which can't be undone, what the Queue was doing before. */
    undoTo?: "paused" | "playing",
  ) {
    const status = undoTo ?? "playing";
    if (isLoaded) {
      // Its exact Place, unless the player still talks about the list before.
      const now = yield* player.snapshot;
      if (now.item && now.item === items?.[now.index]) store.setState({ player: now });
    }
    // Nothing waits from here to the save, so that no other save comes in between.
    if (broughtBack) {
      // It may have been brought back already, or the account may have changed.
      if (!store.getState().recentQueues.includes(broughtBack)) return;
      // First, so that it makes room for the current one.
      kept?.takeOut(broughtBack);
    }
    const replaced = yield* setAside;
    const before = isPlaying(store.getState()) ? "playing" : "paused";
    owner = device?.connection.getState().source;
    choose(queue, status, {
      repeat: broughtBack?.repeat ?? "off",
      positionSeconds: broughtBack?.place.positionSeconds ?? 0,
    });
    pass = broughtBack?.listening;
    showRecent();
    // The same Tracks at the same Place are still another Queue.
    lastKept = undefined;
    yield* keep();
    if (device) {
      yield* device.notices.clear("queue-full");
      if (!undoTo && replaced && owner && isSameAccount(replaced.owner, owner))
        yield* device.notices.show({ type: "queue-replaced", action: undo(replaced, before) });
      else yield* device.notices.clear("queue-replaced");
    }
    if (status === "playing") return yield* start(playQueue);
    // At once, because the lock screen shows what the player has.
    yield* start(together(player.pause, loadQueue));
  });

  const tellUnreadable = device
    ? device.notices.show({ type: "recent-queues-unreadable" })
    : Effect.void;

  const bringBack = Effect.fnUntraced(function* (
    recent: RecentQueue,
    undoTo?: "paused" | "playing",
  ) {
    if (!kept) return;
    const unavailable = new PlayerFailure({ reason: "unavailable" });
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
    Effect.catch(bringBack(replaced, status), (error) => Effect.sync(() => fail(error)));

  /** What the last tap that gave another Queue was on: a list, or a Recent Queue. */
  let lastTap: { readonly on: unknown; readonly index?: number; readonly at: number } | undefined;
  const isSoon = Effect.map(
    Clock.currentTimeMillis,
    (now) => lastTap !== undefined && now - lastTap.at < DOUBLE_TAP_MILLIS,
  );
  /** After a Recent Queue was tapped, something else is in its place, which a double tap hits. */
  const isAfterResuming = Effect.map(isSoon, (soon) => soon && lastTap?.on === "recent-queue");
  const noteTap = (on: unknown, index?: number) =>
    Effect.map(Clock.currentTimeMillis, (at) => {
      lastTap = { on, at, ...(index === undefined ? {} : { index }) };
    });

  const orderAt = (index: number): QueueOrder => ({
    tracks: store.getState().queue ?? [],
    index,
    unshuffled,
  });

  /** Goes on with the Track after the current one, or stops when there is none. */
  const removeCurrent = Effect.fnUntraced(function* (now: PlayerSnapshot) {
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
    Effect.suspend(() => {
      owner = device?.connection.getState().source;
      pass = undefined;
      items = undefined;
      isLoaded = false;
      unshuffled = undefined;
      store.setState({ queue: undefined, shuffled: false, repeat: "off" });
      return together(player.setRepeat("off"), player.prepare({ ...list, resolve: resolveFiles }));
    });

  /** Ends when the work does, or when a pause or another list takes its place. */
  const start = (work: Effect.Effect<void, PlayerFailure>, onlyIfMissing = false) =>
    FiberHandle.run(starting, work, { onlyIfMissing }).pipe(
      Effect.flatMap(Fiber.join),
      Effect.catchCauseIf(Cause.hasInterruptsOnly, () => Effect.void),
    );

  const carryOn = Effect.gen(function* () {
    yield* FiberHandle.awaitEmpty(finding);
    const { queue } = store.getState();
    if (queue && (yield* here).status === "ended") {
      choose(orderAt(0), "playing");
      return yield* playQueue;
    }
    if (queue) showPlayer({ status: "playing" });
    const last = lastListening && (yield* lastListening.find);
    if (!last) return yield* playQueue;
    yield* playList(last);
    yield* player.play;
  });

  const find = Effect.gen(function* () {
    const found = yield* kept?.find ?? Effect.undefined;
    leftBehind = undefined;
    showRecent();
    if (kept?.isRecentDamaged()) yield* tellUnreadable;
    if (!found || !account) return;
    if (!isSameAccount(found.owner, account)) {
      leftBehind = found;
      return;
    }
    owner = account;
    lastKept = found;
    const { tracks, place, repeat } = found;
    const queue = { tracks, index: place.index, unshuffled: found.unshuffled };
    choose(queue, "paused", { positionSeconds: place.positionSeconds, repeat });
    pass = found.listening;
    const track = tracks[place.index];
    if (device?.plays && track && pass?.playedAt !== undefined) {
      yield* Effect.forkIn(device.plays.record(account, track, pass.playedAt, pass.id), scope);
    }
  });

  /** Another account's Queue can't be played. */
  const forget = Effect.gen(function* () {
    owner = undefined;
    store.setState({ recentQueues: [] });
    yield* device?.notices.clear("queue-replaced") ?? Effect.void;
    yield* dropQueue;
  });

  const followAccount = Effect.fnUntraced(function* (next: SourceDetails | undefined) {
    if (!next || (account && isSameAccount(account, next))) return;
    if (account) yield* forget;
    account = next;
    yield* FiberHandle.run(finding, find);
  });

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      // Another run of the app can't do it.
      yield* device?.notices.clear("queue-replaced") ?? Effect.void;
      yield* Effect.ignore(player.pause);
      if (isLoaded) showPlayer(yield* player.snapshot);
      const last = toKeep();
      if (kept && last) yield* Effect.ignore(kept.save(last));
    }),
  );
  if (device) {
    // At once, because a headset may have started the app.
    yield* followAccount(device.connection.getState().source);
    yield* accountsOf(device.connection).pipe(Stream.runForEach(followAccount), Effect.forkScoped);
  }

  /** The Track that is heard keeps its gain until the next one, because Android can't change it. */
  const followReplayGain = ({ settings }: MusicOnDeviceService) =>
    Stream.callback<ReplayGain>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          settings.subscribe(({ replayGain }) => Queue.offerUnsafe(queue, replayGain)),
        ),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    ).pipe(
      Stream.changes,
      Stream.runForEach(() =>
        // One that has ended gets its gains when it starts over.
        store.getState().player.status === "ended"
          ? Effect.void
          : Effect.ignore(change((queue) => queue)),
      ),
    );
  if (device) yield* Effect.forkScoped(followReplayGain(device), { startImmediately: true });

  const stopStarting = Effect.andThen(FiberHandle.clear(finding), FiberHandle.clear(starting));

  const seek = Effect.fnUntraced(function* (positionSeconds: number) {
    const { item } = yield* here;
    if (!item) return;
    if (!isWaiting()) yield* player.seek(positionSeconds);
    else if (!(positionSeconds >= 0 && positionSeconds <= item.durationSeconds))
      return yield* invalidPosition;
    // The player soon says so too, but only this knows that it was a seek.
    if (items) showPlayer({ positionSeconds });
    yield* keep(true);
  });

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
    // The one from before a restart must be there to be kept.
    yield* FiberHandle.awaitEmpty(finding);
    yield* replaceQueue(queue);
  });

  // Use the last real player event. The visible Place can change ahead of the player, as on a seek.
  const countPlay = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    const before = previous;
    previous = now;
    const { item } = now;
    const signedIn = device?.connection.getState().source;
    // A Track that repeats goes back to its start by itself, without a seek. Its index can change
    // while it plays, because the Queue can.
    const isRepeated =
      item !== undefined &&
      now.positionRevision === before.positionRevision &&
      before.positionSeconds - now.positionSeconds > item.durationSeconds / 2;
    if (item !== before.item || isRepeated || before.status === "ended") pass = undefined;
    if (
      !device?.plays ||
      !signedIn ||
      !owner ||
      !isSameAccount(signedIn, owner) ||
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
    const savePass = kept && saving ? Effect.ignore(kept.save(saving)) : Effect.void;
    yield* Effect.forkIn(
      Effect.andThen(savePass, device.plays.record(signedIn, item, playedAt, id)),
      scope,
      {
        startImmediately: true,
      },
    );
  });

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    fail,
    /** Hears what the player says it does. */
    follow: (state: PlayerSnapshot) =>
      Effect.gen(function* () {
        // The player may still talk about the list before.
        if (items && (!state.item || items[state.index] !== state.item)) return;
        store.setState({
          player: state,
          ...(state.status !== "failed" ? { playbackFailure: undefined } : {}),
        });
        yield* countPlay(state);
        yield* keep();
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
        if (!recent || (yield* isAfterResuming)) return;
        yield* noteTap("recent-queue");
        yield* bringBack(recent);
      }),
      /** Loads a list that isn't kept. Development pages can supply their own test files. */
      prepare: (
        list: ReadonlyArray<PlaybackItem>,
        from: PlaybackStart,
        testFiles?: PlaybackPlan["resolve"],
      ) => Effect.andThen(stopStarting, playList({ items: list, start: from }, testFiles)),
      play: Effect.gen(function* () {
        const { status } = yield* here;
        const isOver = status === "ended" && store.getState().queue !== undefined;
        if (isWaiting() || isOver || status === "idle") yield* start(carryOn, true);
        else yield* player.play;
      }),
      pause: Effect.gen(function* () {
        yield* FiberHandle.clear(starting);
        if (isWaiting() && store.getState().queue) showPlayer({ status: "paused" });
        yield* player.pause;
      }),
      /**
       * Never starts playback. Without a Queue, it makes one that is paused at its first Track. Gives how
       * many Tracks still fitted.
       */
      add: Effect.fnUntraced(function* (added: ReadonlyArray<Track>, where: AddedWhere) {
        yield* FiberHandle.awaitEmpty(finding);
        if (added.length === 0) return 0;
        const { queue } = store.getState();
        const fitting = added.slice(0, MOST_TRACKS - (queue?.length ?? 0));
        const leftOut = added.length - fitting.length;
        if (device && leftOut > 0) yield* device.notices.show({ type: "queue-full", leftOut });
        if (fitting.length === 0) return 0;
        if (queue) {
          yield* change((before) => addTracks(before, fitting, where), queue.length);
          return fitting.length;
        }
        yield* setAside;
        owner = device?.connection.getState().source;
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
      /** Plays the Track at a position in the Queue from its start. */
      playAt: Effect.fnUntraced(function* (index: number) {
        const { queue } = store.getState();
        if (!queue?.[index]) return yield* invalidPosition;
        if (yield* isAfterResuming) return;
        if (!isWaiting()) return yield* together(player.skipTo(index), player.play);
        if (index !== store.getState().player.index) pass = undefined;
        showPlayer({ status: "playing", index, item: items?.[index], positionSeconds: 0 });
        yield* keep();
        yield* start(playQueue);
      }),
      /** Goes to the start of the first Track from there, and nowhere from the last, unless it repeats. */
      skip: Effect.fnUntraced(function* (step: -1 | 1) {
        const now = yield* here;
        const { queue, repeat } = store.getState();
        const isWrapping = repeat === "queue" && now.index + step === queue?.length;
        const index = isWrapping ? 0 : now.index + step;
        if (!now.item || (queue && index >= queue.length)) return;
        if (index < 0) return yield* seek(0);
        if (!isWaiting()) return yield* player.skipTo(index);
        pass = undefined;
        showPlayer({ index, item: items?.[index], positionSeconds: 0 });
        yield* keep();
      }),
      seek,
      jump: Effect.fnUntraced(function* (seconds: number) {
        const { item, positionSeconds } = yield* here;
        if (item)
          yield* seek(Math.min(item.durationSeconds, Math.max(0, positionSeconds + seconds)));
      }),
      setSpeed: player.setSpeed,
    },
  };
});
