import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type { StoreApi } from "zustand/vanilla";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { PlaybackStart } from "./player.ts";
import { isSameAccount, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import { Track } from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

/** What the core needs to play albums and to keep the Queue on the device. */
export interface MusicOnDeviceService {
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly covers: RunningMusicLibrary["covers"];
  readonly storage: StorageService;
  readonly plays?: NonNullable<RunningMusicLibrary["plays"]>;
}

export const MusicOnDevice = Context.Service<MusicOnDeviceService>("@soundfold/core/MusicOnDevice");

export interface KeptQueue {
  readonly owner: SourceDetails;
  /** Whole Tracks, so that playing never waits for the library. */
  readonly tracks: ReadonlyArray<Track>;
  readonly place: PlaybackStart;
  readonly inAlbumOrder?: boolean;
  readonly listening?: TrackListening;
}

const TrackListening = Schema.Struct({
  id: Schema.String,
  seconds: Schema.Finite,
  playedAt: Schema.optionalKey(Schema.Finite),
});
export type TrackListening = typeof TrackListening.Type;

const QUEUE = { area: "places", key: "music/queue" } as const;
/** Apart from the Queue, because it changes every few seconds and a Queue can be long. */
const PLACE = { area: "places", key: "music/place" } as const;
const QueueRecord = Schema.fromJsonString(
  Schema.Struct({
    address: Schema.String,
    username: Schema.String,
    tracks: Schema.Array(Track),
    inAlbumOrder: Schema.optionalKey(Schema.Boolean),
  }),
);
const PlaceRecord = Schema.fromJsonString(
  Schema.Struct({
    index: Schema.Int,
    positionSeconds: Schema.Finite,
    listening: Schema.optionalKey(TrackListening),
  }),
);

/** Saves the Queue and the Place in it, and finds them again after a restart. */
export const openKeptQueue = Effect.fnUntraced(function* (device: StorageService) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device),
    Effect.orElseSucceed(() => noStorage),
  );
  const turn = yield* Semaphore.make(1);
  let latest: KeptQueue | undefined;
  let saved: KeptQueue | undefined;

  const write = Effect.suspend(() => {
    const saving = latest;
    if (!saving || saving === saved) return Effect.void;
    const { owner, tracks, place } = saving;
    const queue = {
      address: owner.address,
      username: owner.username,
      tracks,
      inAlbumOrder: saving.inAlbumOrder,
    };
    return storage
      .write([
        // A Place without its Queue would be one in another Queue, so a new one takes both.
        ...(tracks === saved?.tracks && saving.inAlbumOrder === saved.inAlbumOrder
          ? []
          : [{ ...QUEUE, value: JSON.stringify(queue) }]),
        { ...PLACE, value: JSON.stringify({ ...place, listening: saving.listening }) },
      ])
      .pipe(Effect.tap(() => Effect.sync(() => (saved = saving))));
  });

  return {
    find: Effect.fnUntraced(function* (owner: SourceDetails) {
      const queue = Schema.decodeUnknownOption(QueueRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(QUEUE))),
      );
      const place = Schema.decodeUnknownOption(PlaceRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(PLACE))),
      );
      if (Option.isNone(queue) || Option.isNone(place)) return undefined;
      const { tracks, inAlbumOrder, ...account } = queue.value;
      const track = tracks[place.value.index];
      if (!track || !isSameAccount(account, owner)) return undefined;
      const positionSeconds = Math.min(
        Math.max(place.value.positionSeconds, 0),
        track.durationSeconds,
      );
      saved = {
        owner,
        tracks,
        inAlbumOrder: inAlbumOrder ?? true,
        place: { index: place.value.index, positionSeconds },
        ...(place.value.listening === undefined ? {} : { listening: place.value.listening }),
      };
      return saved;
    }),
    /** Saves one at a time, and always the latest. */
    save: (queue: KeptQueue) =>
      Effect.suspend(() => {
        latest = queue;
        return turn.withPermit(write);
      }),
  };
});
