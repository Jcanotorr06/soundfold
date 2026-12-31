import {
  type NowPlaying,
  type QueueSharing,
  type SharedQueue,
  type SourceEffect,
  SourceFailure,
} from "@soundfold/core";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { readTracks } from "./navidrome-library.ts";
import { reader } from "./read-items.ts";

/** The parts of a reply that hold the shared Queue and what is playing. */
export const queueReply = {
  // What is empty or 0 is left out.
  playQueueByIndex: Schema.optional(
    Schema.Struct({
      entry: Schema.optional(Schema.Array(Schema.Unknown)),
      currentIndex: Schema.optional(Schema.Int),
      position: Schema.optional(Schema.Finite),
      changed: Schema.String,
      changedBy: Schema.optional(Schema.String),
    }),
  ),
  nowPlaying: Schema.optional(
    Schema.Struct({ entry: Schema.optional(Schema.Array(Schema.Unknown)) }),
  ),
};
const Reply = Schema.Struct(queueReply);

export type QueueEndpoint =
  | "savePlayQueueByIndex"
  | "getPlayQueueByIndex"
  | "getNowPlaying"
  | "reportPlayback"
  | "scrobble";

const RawPlaying = Schema.Struct({
  id: Schema.NonEmptyString,
  username: Schema.String,
  playerName: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  /** Where it is by now, as the server works it out. */
  positionMs: Schema.optional(Schema.Finite),
  playbackRate: Schema.optional(Schema.Finite),
});
const readPlaying = reader("now-playing", RawPlaying, (raw) => raw);

const invalidReply = Effect.fail(new SourceFailure({ reason: "invalid-reply" }));

/**
 * Shares the Queue by index, because the older endpoints can't tell apart a Track that is in it twice. A
 * request in a device's own name gives that as its `c`, which Navidrome tells the other devices.
 */
export const makeQueueSharing = (
  send: (
    endpoint: QueueEndpoint,
    params?: Readonly<Record<string, string | ReadonlyArray<string>>>,
  ) => SourceEffect<typeof Reply.Type>,
  username: SourceEffect<string>,
) =>
  ({
    readQueue: Effect.gen(function* () {
      const { playQueueByIndex: saved } = yield* send("getPlayQueueByIndex");
      if (!saved) return yield* invalidReply;
      const { entry = [], currentIndex = 0, position = 0, changed, changedBy = "" } = saved;
      const savedAt = Date.parse(changed);
      if (entry.length === 0) return undefined;
      if (Number.isNaN(savedAt)) return yield* invalidReply;
      // A Track that can't be read is left out, and must not move the current one.
      const before = yield* readTracks(entry.slice(0, currentIndex));
      const current = yield* readTracks(entry.slice(currentIndex, currentIndex + 1));
      const after = yield* readTracks(entry.slice(currentIndex + 1));
      const tracks = [...before.items, ...current.items, ...after.items];
      if (tracks.length === 0) return undefined;
      const queue: SharedQueue = {
        tracks,
        index: before.items.length < tracks.length ? before.items.length : 0,
        positionSeconds: current.items.length > 0 ? position / 1000 : 0,
        device: changedBy,
        savedAt,
      };
      return queue;
    }),
    saveQueue: ({ trackIds, index, positionSeconds, device }) =>
      Effect.asVoid(
        send("savePlayQueueByIndex", {
          id: trackIds,
          currentIndex: String(index),
          position: String(Math.round(positionSeconds * 1000)),
          c: device,
        }),
      ),
    readNowPlaying: Effect.gen(function* () {
      const me = (yield* username).toLowerCase();
      const { nowPlaying } = yield* send("getNowPlaying");
      if (!nowPlaying) return yield* invalidReply;
      const now = yield* Clock.currentTimeMillis;
      const { items } = yield* readPlaying(nowPlaying.entry ?? []);
      return items.flatMap((raw): ReadonlyArray<NowPlaying> => {
        const { id, playerName = "", state = "playing", positionMs = 0, playbackRate = 1 } = raw;
        // It lists every account's, and also what is paused.
        if (raw.username.toLowerCase() !== me || !(state === "playing" || state === "starting"))
          return [];
        const playedFor = positionMs / (playbackRate > 0 ? playbackRate : 1);
        return [{ trackId: id, device: playerName, startedAt: now - playedFor }];
      });
    }),
    reportNowPlaying: (trackId, device, positionSeconds) =>
      Effect.asVoid(
        send("scrobble", {
          id: trackId,
          submission: "false",
          position: String(Math.floor(positionSeconds)),
          c: device,
        }),
      ),
    // The play itself is counted elsewhere.
    reportStopped: (trackId, device) =>
      Effect.asVoid(
        send("reportPlayback", {
          mediaId: trackId,
          mediaType: "song",
          positionMs: "0",
          state: "stopped",
          ignoreScrobble: "true",
          c: device,
        }),
      ),
  }) satisfies QueueSharing;
