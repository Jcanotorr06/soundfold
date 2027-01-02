import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { createStore, type StoreApi } from "zustand/vanilla";

import { isRefusal, startEditSync } from "./edit-sync.ts";
import type { Notice } from "./notices.ts";
import { logOperation } from "./observability.ts";
import type { ReportSourceWork, SourceStatus } from "./source-connection.ts";
import {
  type MusicPlaylistService,
  Playlist,
  type PlaylistSummary,
  type SourceFailure,
} from "./sources.ts";
import type { StorageService } from "./storage.ts";

/** Tracks that go at the end of a playlist, few enough for one request. */
const Edit = Schema.Struct({
  playlistId: Schema.String,
  trackIds: Schema.Array(Schema.String),
  /** Whether a request may have reached the server, so that its playlist must be checked first. */
  isSent: Schema.Boolean,
});
type Edit = typeof Edit.Type;
const Saved = Schema.fromJsonString(
  Schema.Struct({
    /** Nothing until the server has said what there is. */
    confirmed: Schema.NullOr(Schema.Array(Playlist)),
    pending: Schema.Array(Edit),
  }),
);
type Snapshot = typeof Saved.Type;

/** Navidrome takes just under 10,000 in one request. docs/library-data.md#edits */
const MOST_AT_ONCE = 5000;

/** How many playlists are read at once. */
const CONCURRENCY = 4;

const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

function countRuns(trackIds: ReadonlyArray<string>, run: ReadonlyArray<string>) {
  let count = 0;
  for (let start = 0; start + run.length <= trackIds.length; start += 1)
    if (run.every((id, index) => trackIds[start + index] === id)) count += 1;
  return count;
}

/**
 * Whether the server has added these Tracks since it was last read. They are next to each other, except
 * those that it silently left out. Other changes may have come before and after.
 */
function isAdded({ trackIds }: Edit, before: Playlist | undefined, after: Playlist) {
  const has = new Set(after.trackIds);
  const run = trackIds.filter((id) => has.has(id));
  return run.length > 0 && countRuns(after.trackIds, run) > countRuns(before?.trackIds ?? [], run);
}

const withId = (playlists: Snapshot["confirmed"], id: string) =>
  playlists?.find((playlist) => playlist.id === id);

const withRead = (playlists: Snapshot["confirmed"], read: Playlist) =>
  playlists?.map((playlist) => (playlist.id === read.id ? read : playlist)) ?? null;

/** The playlists as the listener left them. Those without a pending edit stay the same objects. */
function withPending({ confirmed, pending }: Snapshot) {
  const added = new Map<string, ReadonlyArray<string>>();
  for (const { playlistId, trackIds } of pending)
    added.set(playlistId, [...(added.get(playlistId) ?? []), ...trackIds]);
  return confirmed?.map((playlist) => {
    const trackIds = added.get(playlist.id);
    return trackIds ? { ...playlist, trackIds: [...playlist.trackIds, ...trackIds] } : playlist;
  });
}

/** The listener's playlists and those that others made public. docs/library-data.md#edits */
export const startPlaylists = Effect.fnUntraced(function* (
  source: MusicPlaylistService,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  deviceStorage: StorageService,
  tell: (notice: Notice) => Effect.Effect<void> = () => Effect.void,
  clearNotice: (cause: string) => Effect.Effect<void> = () => Effect.void,
  reportPending?: ReportSourceWork,
) {
  const state = createStore<{ readonly all: ReadonlyArray<Playlist> | undefined }>(() => ({
    all: undefined,
  }));
  /** Whether the app was opened or returned to since the playlists were last read. */
  let isReturning = true;

  const readAll = Effect.fnUntraced(function* (before: ReadonlyArray<Playlist>) {
    const { items, unreadable } = yield* source.readPlaylists;
    const known = new Map(before.map((playlist) => [playlist.id, playlist]));
    const readAgain = isReturning;
    /** Of a playlist that may arrive the next time. It mustn't hold up the others. */
    let failure: SourceFailure | undefined;

    const readOne = (summary: PlaylistSummary) => {
      const last = known.get(summary.id);
      // Without a revision, or with Tracks that the server left out, only reading it again tells.
      const isCertain =
        summary.revision !== undefined && last?.trackIds.length === summary.trackCount;
      if (last && last.revision === summary.revision && (isCertain || !readAgain)) {
        const next = { ...summary, trackIds: last.trackIds };
        return Effect.succeed(isSame(next, last) ? last : next);
      }
      return source.readPlaylist(summary.id).pipe(
        Effect.catchIf(
          ({ reason }) => reason !== "sign-in-required",
          (failed) => {
            const isDeleted = failed.reason === "missing";
            if (!isDeleted && failed.reason !== "invalid-reply") failure = failed;
            // It keeps its last good version.
            return Effect.succeed(isDeleted ? undefined : last);
          },
        ),
      );
    };
    const read = yield* Effect.forEach(items, readOne, { concurrency: CONCURRENCY });
    isReturning = failure !== undefined;
    const listed = new Set(items.map(({ id }) => id));
    // One without an ID could be any of them.
    const kept = before.filter(
      ({ id }) => !listed.has(id) && (unreadable.includes(id) || unreadable.includes(undefined)),
    );
    return { fresh: [...read.flatMap((playlist) => playlist ?? []), ...kept], failure };
  });

  const sync = yield* startEditSync<Snapshot["confirmed"], Edit>(connection, deviceStorage, {
    name: "playlists",
    reportPending,
    saved: Saved,
    empty: { confirmed: null, pending: [] },
    tellDamaged: tell({ type: "playlists-damaged" }),
    publish: (snapshot) => state.setState({ all: snapshot && withPending(snapshot) }),
    signedIn: () => {
      isReturning = true;
    },
    synchronise: Effect.fnUntraced(function* (journal, isCurrent) {
      const { confirmed: known, pending } = journal.read();
      const { fresh, failure } = yield* readAll(known ?? []);
      if (!isCurrent()) return;
      const [first] = pending;
      // Its own read, because one that fails mustn't pass for a playlist without the Tracks.
      const target =
        first?.isSent && withId(fresh, first.playlistId)
          ? yield* source.readPlaylist(first.playlistId)
          : undefined;
      if (!isCurrent()) return;
      if (first && target && isAdded(first, withId(known, first.playlistId), target))
        yield* journal.finish(withRead(fresh, target));
      else
        yield* journal.refresh((before) =>
          before?.length === fresh.length && before.every((one, index) => one === fresh[index])
            ? before
            : fresh,
        );

      while (isCurrent()) {
        const { confirmed, pending: waiting } = journal.read();
        const [edit] = waiting;
        // Once everything else is done, what couldn't be read is tried again, less and less often.
        if (!edit) return failure && (yield* failure);
        const { playlistId, trackIds } = edit;
        const before = withId(confirmed, playlistId);
        let after: Playlist | undefined;
        if (before?.editable) {
          yield* journal.updateFirst((sending) => ({ ...sending, isSent: true }));
          const result = yield* Effect.result(source.addPlaylistTracks(playlistId, trackIds));
          if (Result.isSuccess(result)) after = yield* source.readPlaylist(playlistId);
          else if (!isRefusal(result.failure)) return yield* result.failure;
          if (!isCurrent()) return;
        }
        yield* journal.finish(after ? withRead(confirmed, after) : confirmed);
        if (!after || !isAdded(edit, before, after)) yield* tell({ type: "playlist-refused" });
      }
    }),
  });

  /** Puts Tracks at the end of a playlist, now or once the server can be reached. Says whether it will. */
  const add = (playlistId: string, trackIds: ReadonlyArray<string>) =>
    logOperation(
      "command.playlists.add",
      sync
        .enqueue(({ confirmed }) =>
          withId(confirmed, playlistId)?.editable
            ? Array.from({ length: Math.ceil(trackIds.length / MOST_AT_ONCE) }, (_, part) => ({
                playlistId,
                trackIds: trackIds.slice(part * MOST_AT_ONCE, (part + 1) * MOST_AT_ONCE),
                isSent: false,
              }))
            : [],
        )
        .pipe(
          Effect.tap(() => clearNotice("playlist-unsaved")),
          Effect.catch(() => Effect.as(tell({ type: "playlist-unsaved" }), false)),
        ),
    );

  /**
   * Whether the server no longer has one that it doesn't list. A list can lack one that couldn't be read,
   * so this asks for the playlist itself. Gives nothing if that isn't known.
   */
  const isGone = (playlistId: string) =>
    Effect.gen(function* () {
      const { source: owner } = connection.getState();
      const { all } = state.getState();
      if (!owner || !all) return undefined;
      if (withId(all, playlistId)) return false;
      const result = yield* Effect.result(source.readPlaylist(playlistId));
      if (connection.getState().source !== owner) return undefined;
      if (Result.isSuccess(result)) return false;
      return result.failure.reason === "missing" ? true : undefined;
    }).pipe(Effect.annotateLogs({ source: "music" }));

  return {
    add,
    isGone,
    state: { getState: state.getState, subscribe: state.subscribe },
    setForeground: (visible: boolean) => {
      if (visible) isReturning = true;
      return sync.setForeground(visible);
    },
    /** For when the app may have been away, such as without a connection. */
    refresh: Effect.suspend(() => {
      isReturning = true;
      return sync.refresh;
    }),
  };
});
