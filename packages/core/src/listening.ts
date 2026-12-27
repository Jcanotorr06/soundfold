import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Stream from "effect/Stream";
import { createStore } from "zustand/vanilla";
import { toMusicItem } from "./album-items.ts";
import {
  type KeptQueue,
  MusicOnDevice,
  openKeptQueue,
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
} from "./player.ts";
import { accountsOf, isSameAccount, type SourceDetails } from "./source-connection.ts";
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
  readonly playbackFailure: PlayerFailure | undefined;
};

/** The current Track of the Queue, or nothing while there is no Queue. */
export const currentTrack = ({ queue, player }: ListeningState) => queue?.[player.index];

/** Whether Next has nowhere to go. */
export const isLastTrack = ({ queue, player }: ListeningState) =>
  queue === undefined || player.index + 1 >= queue.length;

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

const beginning: PlaybackStart = { index: 0, positionSeconds: 0 };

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
    playbackFailure: undefined,
  }));

  /** The Queue's items, or undefined while the player has a list that isn't the Queue. */
  let items: ReadonlyArray<PlaybackItem> | undefined;
  /** Whether the player has the Queue already. Until then, its Place is only in the state. */
  let isLoaded = false;
  let inAlbumOrder = true;
  let owner: SourceDetails | undefined;
  let pass: TrackListening | undefined;
  let previous = initial;
  /** What was last given to storage. */
  let lastKept: KeptQueue | undefined;

  const isWaiting = () => items !== undefined && !isLoaded;
  const show = (change: Partial<PlayerSnapshot>) =>
    store.setState((state) => ({ player: { ...state.player, ...change } }));
  const itemOf = (track: Track) =>
    toMusicItem(
      track,
      inAlbumOrder,
      track.coverId === undefined ? undefined : device?.covers.shown(track.coverId),
    );

  const invalidPosition = Effect.fail(new PlayerFailure({ reason: "invalid-position" }));
  const here = Effect.suspend(() =>
    isWaiting() ? Effect.succeed(store.getState().player) : player.snapshot,
  );
  function toKeep(): KeptQueue | undefined {
    const { queue, player: now } = store.getState();
    if (!owner || !queue) return undefined;
    const { index, positionSeconds } = now;
    // Once it has ended, it would start over.
    return {
      owner,
      tracks: queue,
      inAlbumOrder,
      place: now.status === "ended" ? beginning : { index, positionSeconds },
      ...(now.status === "ended" || !pass ? {} : { listening: pass }),
    };
  }

  /** Saves the Queue if enough has changed, without making anyone wait. */
  const keep = (afterSeek = false) =>
    Effect.suspend(() => {
      const next = toKeep();
      if (!kept || !next) return Effect.void;
      if (lastKept?.tracks === next.tracks && lastKept.place.index === next.place.index) {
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
      lastKept = next;
      const save = Effect.catch(kept.save(next), () => {
        // So that the next change is saved, however small it is.
        if (lastKept === next) lastKept = undefined;
        return Effect.logError("queue.save");
      });
      return Effect.asVoid(Effect.forkIn(save, scope, { startImmediately: true }));
    });

  /** Shows a Queue that the player doesn't have yet. */
  function choose(
    tracks: ReadonlyArray<Track>,
    { index, positionSeconds }: PlaybackStart,
    status: "paused" | "playing",
    albumOrder = true,
  ) {
    inAlbumOrder = albumOrder;
    pass = undefined;
    items = tracks.map(itemOf);
    isLoaded = false;
    store.setState({
      queue: tracks,
      player: { status, index, item: items[index], positionSeconds, seekingLimited: false },
      playbackFailure: undefined,
    });
  }

  const awaitCover = (track: Track | undefined) =>
    !device || track?.coverId === undefined || device.covers.shown(track.coverId) !== undefined
      ? Effect.void
      : Effect.asVoid(Effect.timeoutOption(device.covers.load(track.coverId), COVER_WAIT));

  /** Hands the Queue to the player and plays it from its Place. */
  const playQueue = Effect.gen(function* () {
    const { queue: tracks, player: before } = store.getState();
    if (!tracks) return;
    show({ status: "playing" });
    yield* awaitCover(tracks[before.index]);
    const next = tracks.map(itemOf);
    const prepare = Effect.suspend(() => {
      // The Place may have moved while this waited for the cover.
      const { index, positionSeconds } = store.getState().player;
      items = next;
      isLoaded = true;
      previous = { ...idlePlayer, index, positionSeconds, item: next[index] };
      return player.prepare({ items: next, start: { index, positionSeconds }, resolve });
    });
    // Playing doesn't wait for the list to load. A browser wants to hear soon after the tap, and the
    // player shows "Reconnecting…" by itself.
    yield* Effect.all([prepare, player.play], { concurrency: "unbounded", discard: true });
  });

  const playList = (list: Pick<PlaybackPlan, "items" | "start">) =>
    Effect.suspend(() => {
      owner = device?.connection.getState().source;
      pass = undefined;
      items = undefined;
      isLoaded = false;
      store.setState({ queue: undefined });
      return player.prepare({ ...list, resolve });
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
      choose(queue, beginning, "playing", inAlbumOrder);
      return yield* playQueue;
    }
    if (queue) show({ status: "playing" });
    const last = lastListening && (yield* lastListening.find);
    if (!last) return yield* playQueue;
    yield* playList(last);
    yield* player.play;
  });

  const find = Effect.fnUntraced(function* (account: SourceDetails) {
    const found = yield* kept?.find(account) ?? Effect.undefined;
    if (!found) return;
    owner = account;
    lastKept = found;
    choose(found.tracks, found.place, "paused", found.inAlbumOrder);
    pass = found.listening;
    const track = found.tracks[found.place.index];
    if (device?.plays && track && pass?.playedAt !== undefined) {
      yield* Effect.forkIn(device.plays.record(account, track, pass.playedAt, pass.id), scope);
    }
  });

  /** Another account's Queue can't be played. */
  const forget = Effect.gen(function* () {
    yield* FiberHandle.clear(starting);
    items = [];
    pass = undefined;
    isLoaded = false;
    owner = undefined;
    store.setState({ queue: undefined, player: idlePlayer, playbackFailure: undefined });
    yield* Effect.ignore(player.pause);
  });

  let account: SourceDetails | undefined;
  const followAccount = Effect.fnUntraced(function* (next: SourceDetails | undefined) {
    if (!next || (account && isSameAccount(account, next))) return;
    if (account) yield* forget;
    account = next;
    yield* FiberHandle.run(finding, find(next));
  });

  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* Effect.ignore(player.pause);
      if (isLoaded) show(yield* player.snapshot);
      const last = toKeep();
      if (kept && last) yield* Effect.ignore(kept.save(last));
    }),
  );
  if (device) {
    // At once, because a headset may have started the app.
    yield* followAccount(device.connection.getState().source);
    yield* accountsOf(device.connection).pipe(Stream.runForEach(followAccount), Effect.forkScoped);
  }

  const stopStarting = Effect.andThen(FiberHandle.clear(finding), FiberHandle.clear(starting));

  const seek = Effect.fnUntraced(function* (positionSeconds: number) {
    const { item } = yield* here;
    if (!item) return;
    if (!isWaiting()) yield* player.seek(positionSeconds);
    else if (!(positionSeconds >= 0 && positionSeconds <= item.durationSeconds))
      return yield* invalidPosition;
    // The player soon says so too, but only this knows that it was a seek.
    if (items) show({ positionSeconds });
    yield* keep(true);
  });

  // Use the last real player event. The visible Place can change ahead of the player, as on a seek.
  const countPlay = Effect.fnUntraced(function* (now: PlayerSnapshot) {
    const before = previous;
    previous = now;
    const { item } = now;
    const signedIn = device?.connection.getState().source;
    if (item !== before.item || now.index !== before.index || before.status === "ended") {
      pass = undefined;
    }
    if (
      !device?.plays ||
      !signedIn ||
      !owner ||
      !isSameAccount(signedIn, owner) ||
      item?.medium !== "music" ||
      !(item.durationSeconds > 0) ||
      pass?.playedAt !== undefined ||
      item !== before.item ||
      now.index !== before.index ||
      now.positionRevision !== before.positionRevision ||
      (before.status !== "playing" && before.status !== "reconnecting")
    )
      return;

    const elapsed = now.positionSeconds - before.positionSeconds;
    if (elapsed <= 0) return;
    if (!pass) {
      const time = yield* Clock.currentTimeMillis;
      const suffix = yield* Random.nextIntBetween(0, 2 ** 32);
      pass = { id: `${time}-${suffix}`, seconds: 0 };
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
    fail: (error: PlayerFailure) => store.setState({ playbackFailure: error }),
    /** Hears what the player says it does. */
    follow: (state: PlayerSnapshot) =>
      Effect.suspend(() => {
        // The player may still talk about the list before.
        if (items && (!state.item || items[state.index] !== state.item)) return Effect.void;
        store.setState({
          player: state,
          ...(state.status !== "failed" ? { playbackFailure: undefined } : {}),
        });
        return Effect.andThen(countPlay(state), keep());
      }),
    commands: {
      /** Makes an album the Queue and plays it, from the first Track or another one. */
      playTracks: (tracks: ReadonlyArray<Track>, index: number, albumOrder: boolean) =>
        Effect.gen(function* () {
          if (!tracks[index]) return yield* invalidPosition;
          yield* FiberHandle.clear(finding);
          owner = device?.connection.getState().source;
          choose(tracks, { index, positionSeconds: 0 }, "playing", albumOrder);
          yield* keep();
          yield* start(playQueue);
        }),
      /** Loads a list that isn't the Queue and isn't kept. */
      prepare: (list: ReadonlyArray<PlaybackItem>, from: PlaybackStart) =>
        Effect.andThen(stopStarting, playList({ items: list, start: from })),
      play: Effect.gen(function* () {
        const { status } = yield* here;
        const isOver = status === "ended" && store.getState().queue !== undefined;
        if (isWaiting() || isOver || status === "idle") yield* start(carryOn, true);
        else yield* player.play;
      }),
      pause: Effect.gen(function* () {
        yield* FiberHandle.clear(starting);
        if (isWaiting() && store.getState().queue) show({ status: "paused" });
        yield* player.pause;
      }),
      updateUpcoming: player.updateUpcoming,
      /** Goes to the start of the first Track from there, and nowhere from the last. */
      skip: Effect.fnUntraced(function* (step: -1 | 1) {
        const now = yield* here;
        const { queue } = store.getState();
        const index = now.index + step;
        if (!now.item || (queue && index >= queue.length)) return;
        if (index < 0) return yield* seek(0);
        if (!isWaiting()) return yield* player.skipTo(index);
        pass = undefined;
        show({ index, item: items?.[index], positionSeconds: 0 });
        yield* keep();
      }),
      seek,
      jump: Effect.fnUntraced(function* (seconds: number) {
        const { item, positionSeconds } = yield* here;
        if (item)
          yield* seek(Math.min(item.durationSeconds, Math.max(0, positionSeconds + seconds)));
      }),
    },
  };
});
