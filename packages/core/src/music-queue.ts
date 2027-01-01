import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type { StoreApi } from "zustand/vanilla";
import type { RunningDownloads } from "./downloads.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import type { PlaybackStart, Repeat } from "./player.ts";
import { leaveOut, type QueueOrder } from "./queue-order.ts";
import type { Settings } from "./settings.ts";
import { isSameAccount, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import { Track } from "./sources.ts";
import {
  noStorage,
  Storage,
  type StorageChange,
  type StorageKey,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

/** What the core needs to play albums and to keep the Queue on the device. */
export interface MusicOnDeviceService {
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly covers: RunningMusicLibrary["covers"];
  readonly storage: StorageService;
  readonly settings: Pick<StoreApi<Pick<Settings, "replayGain">>, "getState" | "subscribe">;
  readonly notices: {
    readonly show: (notice: Notice) => Effect.Effect<void>;
    readonly clear: (cause: NoticeCause) => Effect.Effect<void>;
    readonly isHeld?: (type: Notice["type"]) => boolean;
  };
  readonly plays?: NonNullable<RunningMusicLibrary["plays"]>;
  /** Tracks that the server no longer has. */
  readonly removedTracks?: RunningMusicLibrary["removedTracks"];
  /** What can be played from this device. */
  readonly downloads?: Pick<RunningDownloads, "find">;
  /** What the listener calls this device, such as "Pixel 9". */
  readonly deviceName: () => string;
}

export const MusicOnDevice = Context.Service<MusicOnDeviceService>("@soundfold/core/MusicOnDevice");

export interface KeptQueue {
  readonly owner: SourceDetails;
  /** Whole Tracks, so that playing never waits for the library. */
  readonly tracks: ReadonlyArray<Track>;
  readonly unshuffled: QueueOrder["unshuffled"];
  readonly repeat: Repeat;
  readonly place: PlaybackStart;
  readonly listening?: TrackListening;
  /** When it was last heard on this device. Missing until it is. */
  readonly leftAt?: number;
  /** Its last Track was heard to the end. Its Place is its start. */
  readonly ended?: boolean;
  /** Set while the other devices don't know of a change to it. */
  readonly changed?: QueueChange;
  readonly sharing?: QueueSharingState;
}

/** When the Queue was first changed on this device while it wasn't playing. */
const QueueChange = Schema.Struct({
  at: Schema.Finite,
  /** When the server's Queue had been saved by then, or null if it had none. Missing if it didn't say. */
  serverSavedAt: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
});
export type QueueChange = typeof QueueChange.Type;

/** What this device knows of the Queue on the server. It outlasts the device's own Queue. */
const QueueSharingState = Schema.Struct({
  /** When the server last had what was heard here, by this device's clock. */
  at: Schema.optionalKey(Schema.Finite),
  /** Another device's save that this one went on from, or turned down, by the server's time of it. */
  seen: Schema.optionalKey(Schema.Finite),
  /**
   * Set from when this device plays as the latest until the server has where it stopped. If the app is killed
   * or the connection lost before that, it still has to be compared and saved.
   */
  isUnsent: Schema.optionalKey(Schema.Boolean),
});
export type QueueSharingState = typeof QueueSharingState.Type;

const TrackListening = Schema.Struct({
  id: Schema.String,
  seconds: Schema.Finite,
  playedAt: Schema.optionalKey(Schema.Finite),
});
export type TrackListening = typeof TrackListening.Type;

/** How many replaced Queues the device keeps. docs/listening.md#the-queue */
const MOST_RECENT = 10;

/** Tells apart what is made at the same moment. */
export const makeId = Effect.gen(function* () {
  const time = yield* Clock.currentTimeMillis;
  return `${time}-${yield* Random.nextIntBetween(0, 2 ** 32)}`;
});

const QUEUE = { area: "places", key: "music/queue" } as const;
/** Apart from the Queue, because it changes every few seconds and a Queue can be long. */
const PLACE = { area: "places", key: "music/place" } as const;
/** Apart from their Tracks, so that finding them after a restart stays quick. */
const RECENT = { area: "places", key: "music/recent-queues" } as const;
const tracksOf = ({ id }: RecentQueue): StorageKey => ({
  area: "places",
  key: `music/recent-queue/${id}`,
});

const TracksFields = {
  tracks: Schema.Array(Track),
  unshuffled: Schema.optionalKey(Schema.Array(Schema.Int)),
};
const TracksRecord = Schema.fromJsonString(Schema.Struct(TracksFields));
const QueueRecord = Schema.fromJsonString(
  Schema.Struct({ address: Schema.String, username: Schema.String, ...TracksFields }),
);
const Place = Schema.Struct({ index: Schema.Int, positionSeconds: Schema.Finite });
const RepeatWay = Schema.Literals(["off", "queue", "track"]);
const PlaceRecord = Schema.fromJsonString(
  Schema.Struct({
    ...Place.fields,
    repeat: Schema.optionalKey(RepeatWay),
    listening: Schema.optionalKey(TrackListening),
    leftAt: Schema.optionalKey(Schema.Finite),
    ended: Schema.optionalKey(Schema.Boolean),
    changed: Schema.optionalKey(QueueChange),
    sharing: Schema.optionalKey(QueueSharingState),
  }),
);

/** A Queue that another one replaced. Its Tracks are read when it is brought back. */
const RecentQueue = Schema.Struct({
  id: Schema.String,
  owner: Schema.Struct({ address: Schema.String, username: Schema.String }),
  /** The one it carries on with, which it is shown by. */
  track: Track,
  trackCount: Schema.Int,
  repeat: RepeatWay,
  place: Place,
  listening: Schema.optionalKey(TrackListening),
  /** When it was last heard, or replaced if it never was. Missing for one from an older app. */
  leftAt: Schema.optionalKey(Schema.Finite),
});
export type RecentQueue = typeof RecentQueue.Type;
const RecentRecord = Schema.fromJsonString(Schema.Array(RecentQueue));

type QueueTracks = Pick<KeptQueue, "tracks" | "unshuffled">;

/** A Queue without some Tracks, or nothing if none are left. One that has none of them stays the same. */
export function queueWithout(
  queue: KeptQueue,
  trackIds: ReadonlySet<string>,
): KeptQueue | undefined {
  const { tracks, unshuffled, place } = queue;
  const rest = leaveOut({ tracks, index: place.index, unshuffled }, ({ id }) => trackIds.has(id));
  if (rest.tracks === tracks) return queue;
  if (rest.tracks.length === 0) return undefined;
  const { listening: _listening, ...withoutListening } = queue;
  const isCurrentOut = trackIds.has(tracks[place.index]?.id ?? "");
  return {
    ...(isCurrentOut ? withoutListening : queue),
    tracks: rest.tracks,
    unshuffled: rest.unshuffled,
    place: { index: rest.index, positionSeconds: isCurrentOut ? 0 : place.positionSeconds },
  };
}

/** Without numbers for every Track, the order from before shuffling is lost. */
const orderOf = ({ tracks, unshuffled }: typeof TracksRecord.Type): QueueTracks => ({
  tracks,
  unshuffled: unshuffled?.length === tracks.length ? unshuffled : undefined,
});

/** Writes the Tracks of a Recent Queue, or removes them. */
const changeTracks = (queue: RecentQueue, tracks?: QueueTracks): StorageChange => ({
  ...tracksOf(queue),
  value: tracks && JSON.stringify(tracks),
});

/** A player can say a little more than the length that the server gave, and nothing starts from there. */
const placeIn = ({ durationSeconds }: Track, { index, positionSeconds }: PlaybackStart) => ({
  index,
  positionSeconds: Math.min(Math.max(positionSeconds, 0), durationSeconds),
});

/** Saves the Queue and the Place in it, with the Recent Queues, and finds them again after a restart. */
export const openKeptQueue = Effect.fnUntraced(function* (device: StorageService) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device),
    Effect.orElseSucceed(() => noStorage),
  );
  const turn = yield* Semaphore.make(1);
  let latest: KeptQueue | undefined;
  let saved: KeptQueue | undefined;
  /** The latest first, of every account. */
  let recent: ReadonlyArray<RecentQueue> = [];
  let savedRecent = recent;
  let hasReadRecent = false;
  let isRecentDamaged = false;
  let sharing: { readonly of: SourceDetails; readonly state: QueueSharingState } | undefined;
  /** The Tracks of those that were replaced since the app opened. */
  const replacedTracks = new WeakMap<RecentQueue, QueueTracks>();

  /** Writes only the Tracks of the Recent Queues that came or went. */
  function recentChanges(): ReadonlyArray<StorageChange> {
    if (recent === savedRecent) return [];
    const came = recent.filter((queue) => !savedRecent.includes(queue));
    // One that lost some of its Tracks keeps its ID, and its record was written just now.
    const went = savedRecent.filter(({ id }) => !recent.some((queue) => queue.id === id));
    return [
      { ...RECENT, value: JSON.stringify(recent) },
      ...came.map((queue) => changeTracks(queue, replacedTracks.get(queue))),
      ...went.map((queue) => changeTracks(queue)),
    ];
  }

  function queueChanges({
    owner: { address, username },
    tracks,
    unshuffled,
    place,
    repeat,
    listening,
    leftAt,
    ended,
    changed,
    sharing: shared,
  }: KeptQueue): ReadonlyArray<StorageChange> {
    const queue = { address, username, tracks, unshuffled };
    return [
      // A Place without its Queue would be one in another Queue, so a new one takes both.
      ...(tracks === saved?.tracks ? [] : [{ ...QUEUE, value: JSON.stringify(queue) }]),
      {
        ...PLACE,
        value: JSON.stringify({
          ...place,
          repeat,
          listening,
          leftAt,
          ended,
          changed,
          sharing: shared,
        }),
      },
    ];
  }

  const write = Effect.suspend(() => {
    const saving = latest;
    const savingRecent = recent;
    // Along with the Queue that took its place, so that neither is lost.
    const changes = [
      ...(saving && saving !== saved ? queueChanges(saving) : []),
      ...recentChanges(),
    ];
    if (changes.length === 0) return Effect.void;
    return storage.write(changes).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          saved = saving ?? saved;
          savedRecent = savingRecent;
        }),
      ),
    );
  });

  /** The Tracks of a Recent Queue, or nothing if they were damaged. */
  const readTracks = Effect.fnUntraced(function* (queue: RecentQueue) {
    const known = replacedTracks.get(queue);
    if (known) return known;
    const stored = yield* storage.read(tracksOf(queue));
    const record = Option.getOrUndefined(Schema.decodeUnknownOption(TracksRecord)(stored));
    return record?.tracks[queue.place.index] && orderOf(record);
  });

  return {
    recent: () => recent,
    isRecentDamaged: () => isRecentDamaged,
    /** What an earlier run knew of the account's shared Queue, also if it left none of its own. */
    sharing: (owner: SourceDetails): QueueSharingState =>
      sharing && isSameAccount(sharing.of, owner) ? sharing.state : {},
    /** Reads what was kept, whoever it belongs to. */
    find: Effect.gen(function* () {
      // Only once, because what is in memory can be newer.
      if (!hasReadRecent) {
        const stored = Option.getOrUndefined(yield* Effect.option(storage.read(RECENT)));
        const found = Schema.decodeUnknownOption(RecentRecord)(stored);
        hasReadRecent = true;
        isRecentDamaged = stored !== undefined && Option.isNone(found);
        if (Option.isSome(found)) savedRecent = recent = found.value;
      }
      const queue = Schema.decodeUnknownOption(QueueRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(QUEUE))),
      );
      const place = Schema.decodeUnknownOption(PlaceRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(PLACE))),
      );
      if (Option.isNone(queue) || Option.isNone(place)) return undefined;
      const { address, username } = queue.value;
      sharing = { of: { address, username }, state: place.value.sharing ?? {} };
      const { repeat = "off" } = place.value;
      const track = queue.value.tracks[place.value.index];
      if (!track) return undefined;
      saved = {
        owner: { address, username },
        ...orderOf(queue.value),
        repeat,
        place: placeIn(track, place.value),
        ...(place.value.listening === undefined ? {} : { listening: place.value.listening }),
        ...(place.value.leftAt === undefined ? {} : { leftAt: place.value.leftAt }),
        ...(place.value.ended ? { ended: true } : {}),
        ...(place.value.changed === undefined ? {} : { changed: place.value.changed }),
        ...(place.value.sharing === undefined ? {} : { sharing: place.value.sharing }),
      };
      return saved;
    }),
    /** Saves one at a time, and always the latest. Without a Queue, only the Recent Queues. */
    save: (queue = latest) =>
      Effect.suspend(() => {
        latest = queue;
        return turn.withPermit(write);
      }),
    /** Makes a Queue a Recent Queue. The next save has it. */
    setAside: Effect.fnUntraced(function* (queue: KeptQueue) {
      const { owner, tracks, unshuffled, repeat, place, listening, leftAt } = queue;
      const track = tracks[place.index];
      if (!track) return undefined;
      const replaced: RecentQueue = {
        leftAt: leftAt ?? (yield* Clock.currentTimeMillis),
        ...(listening && { listening }),
        repeat,
        id: yield* makeId,
        owner,
        track,
        trackCount: tracks.length,
        place: placeIn(track, place),
      };
      replacedTracks.set(replaced, { tracks, unshuffled });
      recent = [replaced, ...recent].slice(0, MOST_RECENT);
      return replaced;
    }),
    /** Takes one out, because it is brought back or can't be. The next save leaves it out. */
    takeOut: (queue: RecentQueue) => {
      recent = recent.filter((other) => other !== queue);
    },
    /** Lets go of every Queue, because the account was removed from this device. */
    forget: () => {
      latest = undefined;
      saved = undefined;
      recent = [];
      savedRecent = recent;
      sharing = undefined;
      isRecentDamaged = false;
    },
    readTracks,
    /** Takes Tracks out of an account's Recent Queues. The next save has them. */
    leaveOut: Effect.fnUntraced(function* (owner: SourceDetails, trackIds: ReadonlySet<string>) {
      for (const queue of recent) {
        if (!isSameAccount(queue.owner, owner)) continue;
        // One that can't be read says so when the listener wants it.
        const found = Option.getOrUndefined(yield* Effect.option(readTracks(queue)));
        if (!found) continue;
        const { repeat, place, listening } = queue;
        const before = { owner, ...found, repeat, place, ...(listening && { listening }) };
        const rest = queueWithout(before, trackIds);
        if (rest === before) continue;
        const track = rest?.tracks[rest.place.index];
        const { listening: _listening, ...kept } = queue;
        const next = rest &&
          track && {
            ...kept,
            track,
            trackCount: rest.tracks.length,
            place: rest.place,
            ...(rest.listening && { listening: rest.listening }),
          };
        if (next) replacedTracks.set(next, { tracks: rest.tracks, unshuffled: rest.unshuffled });
        recent = recent.flatMap((one) => (one === queue ? (next ?? []) : one));
      }
    }),
  };
});
