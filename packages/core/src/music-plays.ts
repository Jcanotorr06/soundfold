import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import type { StoreApi } from "zustand/vanilla";

import { openEditJournal } from "./edit-journal.ts";
import { isRefusal } from "./edit-sync.ts";
import type { Notice } from "./notices.ts";
import { logOperation, logProblem } from "./observability.ts";
import type { PlaybackItem } from "./player.ts";
import {
  accountChangesOf,
  accountOf,
  isAccountOf,
  isSameAccount,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import { noteTime } from "./sorting.ts";
import type { MusicSourceService } from "./sources.ts";
import type { StorageService } from "./storage.ts";

const AlbumPlay = Schema.Struct({ albumId: Schema.String, playedAt: Schema.Finite });
const TrackPlay = Schema.Struct({ trackId: Schema.String, playedAt: Schema.Finite });
/** The server has the older ones, and a long list would make each save slower. */
const MOST_TRACK_PLAYS = 2000;
/** After this many submissions that the server didn't save, a play no longer holds up the others. */
const MOST_SUBMISSIONS = 5;
const Play = Schema.Struct({
  trackId: Schema.String,
  albumId: Schema.optionalKey(Schema.String),
  playedAt: Schema.Finite,
  passId: Schema.optionalKey(Schema.String),
  /** How many submissions got lost on their way. */
  lostSubmissions: Schema.optionalKey(Schema.Finite),
  attempt: Schema.optional(
    Schema.Struct({
      previous: Schema.optionalKey(Schema.Finite),
      acknowledged: Schema.Boolean,
    }),
  ),
});
const Saved = Schema.fromJsonString(
  Schema.Struct({
    confirmed: Schema.Struct({
      albums: Schema.Array(AlbumPlay),
      /** The latest last. */
      tracks: Schema.optionalKey(Schema.Array(TrackPlay)),
      lastPass: Schema.optionalKey(Schema.String),
    }),
    pending: Schema.Array(Play),
  }),
);
type Play = typeof Play.Type;
type Saved = typeof Saved.Type;

function keepAlbum(confirmed: Saved["confirmed"]["albums"], { albumId, playedAt }: Play) {
  if (albumId === undefined) return confirmed;
  const earlier = confirmed.find((album) => album.albumId === albumId);
  if (earlier && earlier.playedAt >= playedAt) return confirmed;
  return [...confirmed.filter((album) => album.albumId !== albumId), { albumId, playedAt }];
}

function keepTrack(confirmed: Saved["confirmed"]["tracks"] = [], { trackId, playedAt }: Play) {
  const earlier = confirmed.find((track) => track.trackId === trackId);
  if (earlier && earlier.playedAt >= playedAt) return confirmed;
  return [...confirmed.filter((track) => track !== earlier), { trackId, playedAt }].slice(
    -MOST_TRACK_PLAYS,
  );
}

/** Save a play before submission, because scrobble increments a count on every request. */
export const startMusicPlays = Effect.fnUntraced(function* (
  source: Pick<MusicSourceService, "reportPlay" | "readLastPlayedAt">,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  storage: StorageService,
  changed: () => void,
  tell: (notice: Notice) => Effect.Effect<void> = () => Effect.void,
  clearNotice: (cause: string) => Effect.Effect<void> = () => Effect.void,
) {
  const wake = yield* Queue.sliding<void>(1);
  const refresh = Effect.asVoid(Queue.offer(wake, undefined));
  const lock = yield* Semaphore.make(1);
  const current = (owner: SourceDetails) => connection.getState().source === owner;
  /** Also while the account has to sign in again, because what is Downloaded still plays. */
  const isOurs = (owner: SourceDetails) => isAccountOf(connection.getState(), owner);
  const open = (owner: SourceDetails) =>
    openEditJournal(
      storage,
      { area: "pending-edits", key: JSON.stringify(["plays", owner.address, owner.username]) },
      (saved): Effect.Effect<Saved> => {
        const empty = { confirmed: { albums: [] }, pending: [] };
        if (saved === undefined) return Effect.succeed(empty);
        const decoded = Schema.decodeOption(Saved)(saved);
        return Option.isSome(decoded)
          ? Effect.succeed(decoded.value)
          : Effect.as(tell({ type: "plays-damaged", cause: "plays-damaged" }), empty);
      },
      changed,
    );
  type Journal = Effect.Success<ReturnType<typeof open>>;
  let loaded: { readonly owner: SourceDetails; readonly journal: Journal } | undefined;
  const journalFor = (owner: SourceDetails) =>
    lock.withPermit(
      Effect.gen(function* () {
        if (!isOurs(owner)) return undefined;
        if (loaded && isSameAccount(loaded.owner, owner)) return loaded.journal;
        const journal = yield* open(owner);
        if (!isOurs(owner)) return undefined;
        loaded = { owner, journal };
        changed();
        return journal;
      }),
    );

  const finish = (journal: Journal, play: Play, rejected: boolean) => {
    const confirmed = journal.read().confirmed;
    return journal
      .finish({
        ...confirmed,
        ...(rejected
          ? {}
          : {
              albums: keepAlbum(confirmed.albums, play),
              tracks: keepTrack(confirmed.tracks, play),
            }),
        ...(play.passId === undefined ? {} : { lastPass: play.passId }),
      })
      .pipe(
        Effect.andThen(
          rejected ? tell({ type: "play-refused", cause: "play-refused" }) : Effect.void,
        ),
      );
  };

  /** Says whether the play was lost on its way, and has to be sent again. */
  const send = Effect.fnUntraced(function* (owner: SourceDetails, journal: Journal, play: Play) {
    const { trackId, playedAt } = play;
    let attempt = play.attempt;
    if (!attempt) {
      // If already offline, leave this play unsent. A request may get through even if its reply
      // says the connection was lost, so save the attempt before making the request.
      const before = yield* Effect.result(source.readLastPlayedAt(trackId));
      if (!current(owner)) return;
      if (Result.isFailure(before)) {
        if (isRefusal(before.failure)) return yield* finish(journal, play, true);
        if (before.failure.reason === "invalid-reply") {
          yield* logProblem("play.unverified");
          return yield* finish(journal, play, false);
        }
        return yield* before.failure;
      }
      const previous = before.success;
      // The submission that seemed lost arrived after all.
      if (play.lostSubmissions && previous === playedAt) return yield* finish(journal, play, false);
      const sending = { acknowledged: false, ...(previous === undefined ? {} : { previous }) };
      attempt = sending;
      yield* journal.updateFirst((first) => ({
        ...first,
        attempt: sending,
      }));
      if (!current(owner)) return;
      const reply = yield* Effect.result(source.reportPlay(trackId, playedAt));
      if (!current(owner)) return;
      if (Result.isFailure(reply) && isRefusal(reply.failure))
        return yield* finish(journal, play, true);
      if (Result.isFailure(reply) && reply.failure.reason === "sign-in-required") {
        yield* journal.updateFirst((first) => ({ ...first, attempt: undefined }));
        return yield* reply.failure;
      }
      if (Result.isSuccess(reply)) {
        const acknowledged = { ...attempt, acknowledged: true };
        yield* journal.updateFirst((first) => ({ ...first, attempt: acknowledged }));
        attempt = acknowledged;
      }
    }

    const after = yield* Effect.result(source.readLastPlayedAt(trackId));
    if (!current(owner)) return;
    if (Result.isFailure(after)) {
      if (isRefusal(after.failure)) return yield* finish(journal, play, true);
      if (after.failure.reason === "invalid-reply") {
        yield* logProblem("play.unverified");
        return yield* finish(journal, play, false);
      }
      return yield* after.failure;
    }
    // A newer time can hide an earlier offline play, and then an inconclusive read ends the attempt. An
    // unchanged older time shows that nothing was saved: refused after "ok", and otherwise lost on its way.
    const isUnsaved =
      after.success === attempt.previous &&
      (after.success === undefined || after.success < playedAt);
    const lostSubmissions = (play.lostSubmissions ?? 0) + 1;
    if (isUnsaved && !attempt.acknowledged && lostSubmissions < MOST_SUBMISSIONS) {
      yield* journal.updateFirst((first) => ({ ...first, attempt: undefined, lostSubmissions }));
      yield* logProblem("play.lost");
      return true;
    }
    const rejected = isUnsaved && attempt.acknowledged;
    if (after.success !== playedAt && !rejected) yield* logProblem("play.unverified");
    yield* finish(journal, play, rejected);
    if (after.success === playedAt) yield* clearNotice("play-refused");
  });

  yield* accountChangesOf(connection).pipe(
    Stream.switchMap((change) =>
      Stream.fromEffectDrain(
        Effect.gen(function* () {
          const owner = change === "removed" ? undefined : change;
          if (change === "removed") loaded = undefined;
          changed();
          yield* clearNotice("play-refused");
          yield* clearNotice("play-unsaved");
          yield* clearNotice("plays-damaged");
          if (!owner) return;
          const journal = yield* journalFor(owner);
          if (!journal) return;
          let delay = 1000;
          while (current(owner)) {
            const next = journal.read().pending[0];
            if (!next) {
              yield* Queue.take(wake);
              continue;
            }
            const sent = yield* Effect.result(
              logOperation("command.plays.send", send(owner, journal, next)),
            );
            if (Result.isSuccess(sent) && !sent.success) {
              delay = 1000;
              continue;
            }
            const isWoken = yield* Effect.timeoutOption(Queue.take(wake), delay);
            // The server may only just be back, so a problem right after that isn't an old one.
            delay = Option.isSome(isWoken) ? 1000 : Math.min(delay * 2, 300_000);
          }
        }),
      ),
    ),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return {
    refresh,
    record: (
      owner: SourceDetails,
      item: Pick<PlaybackItem, "id" | "albumId">,
      playedAt: number,
      passId?: string,
    ) =>
      logOperation(
        "command.plays.record",
        Effect.gen(function* () {
          const journal = yield* journalFor(owner);
          if (!journal || !isOurs(owner)) return;
          const { id: trackId, albumId } = item;
          yield* journal
            .enqueue(({ pending, confirmed }) => {
              if (
                passId !== undefined &&
                (confirmed.lastPass === passId || pending.some((play) => play.passId === passId))
              )
                return [];
              return [
                {
                  trackId,
                  playedAt,
                  ...(albumId === undefined ? {} : { albumId }),
                  ...(passId === undefined ? {} : { passId }),
                },
              ];
            })
            .pipe(
              Effect.tap(refresh.pipe(Effect.andThen(clearNotice("play-unsaved")))),
              Effect.catch(() => tell({ type: "play-unsaved", cause: "play-unsaved" })),
            );
        }),
      ),
    /** When this account last played each album and Track here. */
    times: () => {
      const owner = accountOf(connection.getState());
      const saved = owner && loaded && isSameAccount(loaded.owner, owner) && loaded.journal.read();
      const albums = new Map<string, number>();
      const tracks = new Map<string, number>();
      if (!saved) return { albums, tracks };
      const { confirmed, pending } = saved;
      for (const { albumId, playedAt } of confirmed.albums) noteTime(albums, albumId, playedAt);
      for (const { trackId, playedAt } of confirmed.tracks ?? [])
        noteTime(tracks, trackId, playedAt);
      for (const { albumId, trackId, playedAt } of pending) {
        if (albumId !== undefined) noteTime(albums, albumId, playedAt);
        noteTime(tracks, trackId, playedAt);
      }
      return { albums, tracks };
    },
  };
});
