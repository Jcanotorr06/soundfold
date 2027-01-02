import * as Effect from "effect/Effect";
import * as Clock from "effect/Clock";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import type { StoreApi } from "zustand/vanilla";

import { isPlayedLater, SHARE_EVERY_MILLIS } from "./latest-listening.ts";
import type { QueueSharingState } from "./music-queue.ts";
import { logOperation } from "./observability.ts";
import { isSameAccount, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import type { NowPlaying, QueueSharing, SharedQueue, Track } from "./sources.ts";

/** What each device's own name comes after, so that Soundfold's can be told from other apps'. */
const PREFIX = "Soundfold on ";
/** The name that a device goes by at the server, such as "Soundfold on Pixel 9". */
const sharedNameOf = (deviceName: string) => `${PREFIX}${deviceName}`;
/** What the listener calls a device, or nothing if it didn't say. Another app has only its own name. */
export const deviceOf = (sharedName: string) =>
  (sharedName.startsWith(PREFIX) ? sharedName.slice(PREFIX.length) : sharedName) || undefined;

/** Two devices can start at the same moment, and a request can be lost, so it soon looks again. */
const LOOK_AGAIN_MILLIS = 5000;
/** A Place that can't be saved after playing is tried less and less often, up to this. */
const LONGEST_WAIT_MILLIS = 300_000;
/** How long a Queue that reads as empty may take to be there after all. */
const EMPTY_WAIT = "250 millis";
/** Two reads of where a device is differ by about as long as the requests took. */
const JITTER_MILLIS = 5000;

/** The device's own Queue, and where music is in it. */
export interface OwnQueue {
  readonly owner: SourceDetails;
  readonly tracks: ReadonlyArray<Track>;
  readonly index: number;
  readonly positionSeconds: number;
  readonly isPlaying: boolean;
  /** When it was last heard. */
  readonly leftAt: number | undefined;
}

/** Where music stopped on this device, until the others know. */
interface Stop {
  readonly queue: OwnQueue;
  readonly role: Role;
  /** Others can have played and stopped in the meantime, so the Queue that the server has is compared first. */
  readonly isLate: boolean;
}

/**
 * What a device that plays does for the others:
 * - "silent": nothing, because another one started later.
 * - "claiming": it is the latest, but the others don't know that yet.
 * - "settling": they do, unless one of them claimed at the same moment.
 * - "saving": it goes on saving until another one starts later.
 */
type Role = "silent" | "claiming" | "settling" | "saving";

const isSoundfold = ({ device }: NowPlaying) => device.startsWith(PREFIX);

/** Whether it plays another Track, or went to another place in the same one. */
const hasJumped = (now: NowPlaying, before: NowPlaying) =>
  now.trackId !== before.trackId || Math.abs(now.startedAt - before.startedAt) > JITTER_MILLIS;

/**
 * Saves the Queue for the account's other devices while music plays here, until one of them starts later.
 * docs/listening.md#the-shared-queue
 */
export const startSharedQueue = Effect.fnUntraced(function* (
  source: QueueSharing,
  connection: Pick<StoreApi<SourceStatus>, "getState">,
  deviceName: () => string,
  sharing: {
    readonly get: () => QueueSharingState;
    /** Keeps whether the server lacks what is heard here. */
    readonly setUnsent: (isUnsent: boolean) => void;
    /** Hears that the server now has the Queue as it is here. */
    readonly onSaved: Effect.Effect<void>;
    /** The Queue stopped here, and the server has it, or another one is the latest. */
    readonly onSettled: Effect.Effect<void>;
  },
) {
  const clock = yield* Clock.Clock;
  const wake = yield* Queue.sliding<void>(1);
  const signal = () => void Queue.offerUnsafe(wake, undefined);

  let own: OwnQueue | undefined;
  let role: Role = "silent";
  let stopped: Stop | undefined;
  /** Whether it is the listener who stops it here, and not a call or the sleep timer. */
  let isStoppedByListener = false;
  /** How often sharing failed since it last worked or the listener used this device. */
  let failures = 0;
  /** When the listener last used this device, and whether the server could have been told then. */
  let claimed = { at: 0, isLate: false };
  /** What the others played when this device last looked as the latest. */
  let others: ReadonlyMap<string, NowPlaying> = new Map();
  let reported: NowPlaying | undefined;
  let saved: { readonly queue: OwnQueue; readonly at: number } | undefined;
  /** Its earlier names are still at the server for a while after the listener changes it. */
  const ownNames = new Set<string>();

  function ownName() {
    const name = sharedNameOf(deviceName());
    ownNames.add(name);
    return name;
  }
  const isOwnName = (name: string) => name === ownName() || ownNames.has(name);

  function claim() {
    claimed = { at: clock.currentTimeMillisUnsafe(), isLate: false };
    role = "claiming";
    stopped = undefined;
    isStoppedByListener = false;
    failures = 0;
    sharing.setUnsent(true);
    signal();
  }
  /** The server couldn't be told what was just done here. */
  function noteLate() {
    if (role === "claiming") claimed = { ...claimed, isLate: true };
    if (stopped) stopped = { ...stopped, isLate: true };
  }
  function fallSilent() {
    role = "silent";
    sharing.setUnsent(false);
  }
  function stopWith(stop: Stop) {
    stopped = stop;
    failures = 0;
    sharing.setUnsent(true);
    signal();
  }

  /** Another account can sign in between two requests. */
  function isSignedIn({ owner }: OwnQueue) {
    const { source: account } = connection.getState();
    return account !== undefined && isSameAccount(account, owner);
  }

  const readOthers = Effect.map(source.readNowPlaying, (entries) =>
    entries.filter(({ device }) => !isOwnName(device)),
  );

  /** Whether another device began to play, or was used, after this one last looked. */
  const isOvertaken = Effect.fnUntraced(function* (as: Role) {
    const entries = yield* readOthers;
    const later = entries.filter((entry) => {
      const before = others.get(entry.device);
      // Another app says what it plays with every Track. Soundfold only does while it is the latest.
      return !before || (isSoundfold(entry) && hasJumped(entry, before));
    });
    if (later.length > 0) {
      if (as !== "settling" || !later.every(isSoundfold)) return true;
      // Each saves before it says that it plays, so the server knows which one claimed last.
      const last = yield* source.readQueue;
      if (!last || !isOwnName(last.device)) return true;
    }
    others = new Map(entries.map((entry) => [entry.device, entry]));
    return false;
  });

  const withdraw = Effect.suspend(() => {
    if (!reported) return Effect.void;
    const { trackId, device } = reported;
    reported = undefined;
    // The server forgets it by itself later.
    return Effect.ignore(source.reportStopped(trackId, device));
  });

  /** Tells the others what plays here, unless they know. */
  const report = Effect.fnUntraced(function* (queue: OwnQueue) {
    const trackId = queue.tracks[queue.index]?.id;
    if (trackId === undefined || !isSignedIn(queue)) return;
    const { positionSeconds } = queue;
    const startedAt = (yield* Clock.currentTimeMillis) - positionSeconds * 1000;
    const next = { trackId, device: ownName(), startedAt };
    if (reported?.device === next.device && !hasJumped(next, reported)) return;
    if (reported && reported.device !== next.device) yield* withdraw;
    yield* source.reportNowPlaying(trackId, next.device, positionSeconds);
    reported = next;
  });

  const save = Effect.fnUntraced(function* (queue: OwnQueue) {
    if (!isSignedIn(queue)) return;
    const { tracks, index, positionSeconds } = queue;
    yield* source.saveQueue({
      trackIds: tracks.map(({ id }) => id),
      index,
      positionSeconds,
      device: ownName(),
    });
    saved = { queue, at: yield* Clock.currentTimeMillis };
    yield* sharing.onSaved;
  });

  /** Who saved last, and what. One that is empty is read again before it is believed. */
  const latest = Effect.gen(function* () {
    const found: SharedQueue | undefined = yield* source.readQueue;
    if (found) return found;
    yield* Effect.sleep(EMPTY_WAIT);
    return yield* source.readQueue;
  }).pipe((read) => logOperation("command.queue.read-shared", read));

  /** Whether another device played after this one stopped, or could have. */
  const isOutdated = Effect.fnUntraced(function* ({ queue }: Stop) {
    const found = yield* latest;
    if (!found || isOwnName(found.device)) return false;
    const { seen } = sharing.get();
    if (found.savedAt === seen) return false;
    const ahead = yield* source.clockAhead ?? Effect.undefined;
    // The server's Queue can have been played long before it was saved, but never after. So only an earlier
    // save is sure to be older, and only if the server's clock can be read.
    return ahead === undefined || isPlayedLater(found, queue.leftAt, sharing.get(), ahead);
  });

  /**
   * Whether another device that plays now could have started after the listener used this one, which the server
   * couldn't be told at the time. One that has stopped since is older than what is heard here.
   */
  const isClaimOutdated = Effect.fnUntraced(function* (entries: ReadonlyArray<NowPlaying>) {
    if (!claimed.isLate || entries.length === 0) return false;
    const found = yield* latest;
    if (!found || isOwnName(found.device) || found.savedAt === sharing.get().seen) return false;
    const ahead = yield* source.clockAhead ?? Effect.undefined;
    return ahead === undefined || found.savedAt - ahead > claimed.at;
  });

  const shareStop = Effect.fnUntraced(function* (stop: Stop) {
    const isLatest = stop.isLate
      ? !(yield* isOutdated(stop))
      : stop.role === "claiming" || !(yield* isOvertaken(stop.role));
    yield* withdraw;
    // As it was when it stopped, because later changes stay on this device.
    if (isLatest && stopped === stop) yield* save(stop.queue);
    if (stopped !== stop) return;
    stopped = undefined;
    sharing.setUnsent(false);
    yield* sharing.onSettled;
  });

  const sharePlaying = Effect.gen(function* () {
    const isClaim = role === "claiming";
    if (isClaim) {
      // The listener can use it again during the requests, and then it claims once more.
      role = "settling";
      const entries = yield* readOthers;
      const isOutdone = yield* isClaimOutdated(entries);
      if (role !== "settling") return;
      if (isOutdone) {
        fallSilent();
        return yield* withdraw;
      }
      others = new Map(entries.map((entry) => [entry.device, entry]));
    } else if (yield* isOvertaken(role)) {
      // Unless it was used meanwhile.
      if (role === "claiming") return;
      fallSilent();
      return yield* withdraw;
    } else if (role === "settling") role = "saving";
    // It may have changed since, and this runs again if it stopped.
    const queue = own;
    if (!queue?.isPlaying) return;
    const now = yield* Clock.currentTimeMillis;
    if (
      isClaim ||
      saved?.queue.tracks !== queue.tracks ||
      saved.queue.index !== queue.index ||
      now - saved.at >= SHARE_EVERY_MILLIS
    )
      yield* save(queue);
    yield* report(queue);
  }).pipe(
    Effect.tapError(() =>
      Effect.sync(() => {
        if (role === "settling") role = "claiming";
      }),
    ),
  );

  const share = Effect.suspend(() => {
    const queue = stopped?.queue ?? own;
    if (!queue || !isSignedIn(queue)) {
      // Signed out, it waits, and others can play meanwhile. Another account has nothing to do with it.
      if (connection.getState().source) stopped = undefined;
      else noteLate();
      return Effect.void;
    }
    if (stopped) return shareStop(stopped);
    return role === "silent" || !queue.isPlaying ? Effect.void : sharePlaying;
  });

  /** How long until it looks again by itself, if it does. */
  const nextLook = Effect.map(Clock.currentTimeMillis, (now) => {
    if (stopped && !isSignedIn(stopped.queue)) return undefined;
    if (stopped)
      return failures < 2
        ? LOOK_AGAIN_MILLIS
        : Math.min(SHARE_EVERY_MILLIS * 2 ** (failures - 2), LONGEST_WAIT_MILLIS);
    if (role === "silent" || !own?.isPlaying) return undefined;
    if (failures > 0) return failures === 1 ? LOOK_AGAIN_MILLIS : SHARE_EVERY_MILLIS;
    if (role !== "saving") return LOOK_AGAIN_MILLIS;
    return Math.max(LOOK_AGAIN_MILLIS, (saved?.at ?? now) + SHARE_EVERY_MILLIS - now);
  });

  yield* Effect.forever(
    Effect.gen(function* () {
      const millis = yield* nextLook;
      yield* Effect.raceFirst(
        Queue.take(wake),
        millis === undefined ? Effect.never : Effect.sleep(millis),
      );
      const stop = stopped;
      const result = yield* Effect.result(logOperation("command.queue.share", share));
      if (Result.isSuccess(result)) failures = 0;
      else {
        failures += 1;
        if (role === "claiming") claimed = { ...claimed, isLate: true };
        if (stop && stopped === stop) stopped = { ...stop, isLate: true };
      }
    }),
  ).pipe(Effect.forkScoped);

  return {
    /** Hears of every change of the device's own Queue. Gets nothing while there is none. */
    follow: (next: OwnQueue | undefined) => {
      const before = own;
      // A Queue that is Parked is gone here, and was last at its Place.
      own = next ?? (before && { ...before, isPlaying: false });
      if (own?.isPlaying) {
        // Only the listener changes the Queue.
        if (!before?.isPlaying || own.tracks !== before.tracks) claim();
        else if (
          own.index !== before.index ||
          // It repeats its Track.
          (before.positionSeconds - own.positionSeconds) * 1000 > JITTER_MILLIS
        )
          signal();
        return;
      }
      if (!own || !before?.isPlaying) return;
      if (role !== "silent" || isStoppedByListener)
        stopWith({ queue: own, role, isLate: role === "claiming" && claimed.isLate });
      role = "silent";
      isStoppedByListener = false;
    },
    /** An earlier run was killed before the server had where this Queue stopped. */
    goOnWith: (queue: OwnQueue) => {
      if (!stopped && !own?.isPlaying) stopWith({ queue, role: "claiming", isLate: true });
    },
    /** This device goes on from another one's Queue, so where its own stopped isn't the latest. */
    giveUp: () => {
      stopped = undefined;
      sharing.setUnsent(false);
    },
    /** The account was removed from this device, so nothing that was heard here is shared any more. */
    forget: () => {
      own = undefined;
      saved = undefined;
      stopped = undefined;
      reported = undefined;
      others = new Map();
      role = "silent";
    },
    /** A Source can be reached again. */
    retry: Effect.sync(signal),
    /** The listener did something with what plays here, so this device takes over again. */
    takeOver: Effect.sync(() => {
      if (own?.isPlaying) claim();
    }),
    /** The listener is about to stop it. If no later device plays by then, its Place is the latest. */
    takeOverOnStop: Effect.sync(() => {
      isStoppedByListener = own?.isPlaying === true;
    }),
    isOwnName,
    clockAhead: source.clockAhead ?? Effect.undefined,
    latest,
  };
});
