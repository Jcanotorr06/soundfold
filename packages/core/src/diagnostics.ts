import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as References from "effect/References";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { isPlaying, type ListeningState } from "./listening.ts";
import { isNoted, logOperation, logProblem, Problem } from "./observability.ts";
import { mediumOfKind } from "./medium-of-kind.ts";
import { sourceKindOf, type SourceStatus } from "./source-connection.ts";
import type { Medium } from "./player.ts";
import {
  noStorage,
  type SourceKind,
  Storage,
  type StorageChange,
  StorageFailure,
  type StorageKey,
  type StorageService,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";
import { stripMessage } from "./strip-message.ts";

const HOUR = 3_600_000;
const LONGEST = 7 * 24 * HOUR;
/** Counted in bytes, as the files of a database hold them. */
const MOST = 5_000_000;
/** Small enough that writing one for each problem costs little. */
const CHUNK_SIZE = 32_000;
/** Retries are at most 5 minutes apart, so a problem that goes on stays one entry. */
export const TOGETHER = 600_000;
/** What can wait until storage is open. */
const MOST_WAITING = 1000;

const about = {
  operation: Schema.String,
  error: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.Finite),
  source: Schema.optionalKey(Schema.Literals(["music", "books-and-shows"])),
  /** By the server's ID, never by its title. */
  item: Schema.optionalKey(Schema.Struct({ kind: Schema.String, id: Schema.String })),
  /** A library's own message, stripped of what could be private. The only free text. */
  detail: Schema.optionalKey(Schema.String),
};
const Entry = Schema.Struct({
  /** When it first and last happened. */
  time: Schema.Finite,
  until: Schema.Finite,
  times: Schema.Int,
  ...about,
});
/** One problem in the diagnostics record. docs/failures-and-diagnostics.md#what-may-be-written-to-it */
export type DiagnosticsEntry = typeof Entry.Type;
type Noted = Omit<DiagnosticsEntry, "time" | "until" | "times">;

const Entries = Schema.fromJsonString(Schema.Array(Entry));
const HEAD: StorageKey = { area: "diagnostics", key: "head" };
/** Which numbered chunks there are. */
const Head = Schema.fromJsonString(Schema.Struct({ first: Schema.Int, count: Schema.Int }));
const keyOf = (id: number): StorageKey => ({ area: "diagnostics", key: `entries/${id}` });
const RUNNING: StorageKey = { area: "diagnostics", key: "running" };

/** Says that the app is in use, where it can still be read after a crash. */
export interface RunMark {
  /** Whether an earlier run left it there. */
  readonly wasLeft: Effect.Effect<boolean>;
  readonly set: (inUse: boolean) => Effect.Effect<void>;
}

const markIn = (storage: StorageService): RunMark => ({
  wasLeft: Effect.map(
    Effect.option(storage.read(RUNNING)),
    (stored) => Option.getOrUndefined(stored) !== undefined,
  ),
  set: (inUse) => Effect.ignore(storage.write([{ ...RUNNING, value: inUse ? "yes" : undefined }])),
});

/** What a library's message about these accounts must not hold. */
export const accountWords = (
  connections: ReadonlyArray<Pick<StoreApi<SourceStatus>, "getState">>,
) =>
  connections.flatMap((connection) => {
    const { source, remembered } = connection.getState();
    const account = source ?? remembered;
    if (!account) return [];
    const host = /^https?:\/\/([^/:]+)/iu.exec(account.address)?.[1];
    return [account.username, ...(host === undefined ? [] : [host])];
  });

const mediumOf = new Map<string, Medium>(Object.entries(mediumOfKind));
/** What is only ever done with one Source, for entries that don't name it. */
const operationsOf: Readonly<Record<SourceKind, RegExp>> = {
  music:
    /^(?:command\.(?:downloads|favourites|playlists|plays|queue)\.|command\.player\.(?:play-album|play-tracks|play-shuffled|resume-queue|add|move|remove|play-at|toggle-shuffle|step-repeat)$|command\.library\.read-music|notice\.(?:download|favourite|playlist|play-|plays-|recent-queues)|downloads?\.|play\.|queue\.)/u,
  "books-and-shows":
    /^(?:command\.(?:bookmarks|up-next|spoken-progress|books-and-shows)\.|command\.player\.(?:mark-finished|resume-from-device|set-show-speed|set-auto-play|go-to-|skip-chapter|bookmark-)|command\.library\.read-(?:books|shows|notes|progress)|notice\.(?:bookmark|up-next|places-|completion-)|spoken-|show-)/u,
};
/** Which Source it is about, if it is about one. */
function sourceOf({ source, item, operation }: Noted): SourceKind | undefined {
  if (source) return source;
  const medium = item && mediumOf.get(item.kind);
  if (medium) return sourceKindOf(medium);
  return (["music", "books-and-shows"] as const).find((kind) => operationsOf[kind].test(operation));
}

/** At most four bytes for any sign outside of ASCII. */
const sizeOf = (entry: DiagnosticsEntry) =>
  JSON.stringify(entry).replaceAll(/[^\u0020-\u007e]/gu, "four").length + 1;
/** Everything but when. */
const sameness = ({ time: _time, until: _until, times: _times, ...rest }: DiagnosticsEntry) =>
  JSON.stringify(rest);

/** Entries that are saved together. */
interface Chunk {
  readonly id: number;
  readonly entries: Array<DiagnosticsEntry>;
  /** Where the latest entry about each problem is. */
  readonly latest: Map<string, number>;
  size: number;
}

const makeChunk = (id: number, entries: ReadonlyArray<DiagnosticsEntry> = []): Chunk => ({
  id,
  entries: [...entries],
  latest: new Map(entries.map((entry, index) => [sameness(entry), index])),
  // Its brackets too.
  size: entries.reduce((sum, entry) => sum + sizeOf(entry), 2),
});

/**
 * Keeps what went wrong lately. It needs nothing to begin with, so that it can note problems of starting.
 * They wait until it is opened.
 */
export const makeDiagnostics = Effect.gen(function* () {
  const store = createStore<{ readonly entries: ReadonlyArray<DiagnosticsEntry> }>(() => ({
    entries: [],
  }));
  const wake = yield* Queue.sliding<void>(1);
  const lock = yield* Semaphore.make(1);
  let privateWords: (() => ReadonlyArray<string>) | undefined;
  /** For each Source that was disconnected, whether it still is. */
  const removals = new Map<SourceKind, () => boolean>();
  let waiting: Array<{ readonly time: number; readonly noted: Noted }> = [];
  let chunks: Array<Chunk> = [];
  let storage: StorageService | undefined;
  /** Until then nothing is saved, because that would replace what is stored. */
  let isLoaded = false;
  /** The chunks that storage doesn't have as they are now, also those that are gone. */
  const unsaved = new Set<number>();

  let mark: RunMark | undefined;
  let marked = false;
  const use = { visible: false, playing: false, leaving: false };

  const logger = Logger.make(({ message, date, fiber }) => {
    // Effect gives everything that was logged at once as a list.
    const problem: unknown = Array.isArray(message) ? message[0] : message;
    if (!(problem instanceof Problem) || waiting.length >= MOST_WAITING) return;
    const { operation, error, reason, status, item, detail } = problem;
    const { source } = fiber.getRef(References.CurrentLogAnnotations);
    const said = detail && Redacted.value(detail);
    const noted: Noted = {
      operation,
      ...(error !== undefined && { error }),
      ...(reason !== undefined && { reason }),
      ...(status !== undefined && { status }),
      ...((source === "music" || source === "books-and-shows") && { source }),
      ...(item && { item: { kind: item.kind, id: item.id } }),
      ...(said && {
        detail: stripMessage(said.message, [...said.hide, ...(privateWords?.() ?? [])]),
      }),
    };
    // A request can still fail after its Source was removed. Connecting or removing one is still noted.
    const kind = sourceOf(noted);
    if (kind && removals.get(kind)?.() && !operation.startsWith("command.sources.")) return;
    waiting.push({ time: date.getTime(), noted });
    Queue.offerUnsafe(wake, undefined);
  });

  function keep(entry: DiagnosticsEntry) {
    const { time, until, times } = entry;
    let last = chunks.at(-1);
    const same = sameness(entry);
    const at = last?.latest.get(same) ?? -1;
    const before = last?.entries[at];
    if (last && before && Math.abs(time - before.until) <= TOGETHER) {
      const now = { ...before, until: Math.max(until, before.until), times: before.times + times };
      last.entries[at] = now;
      last.size += sizeOf(now) - sizeOf(before);
    } else {
      if (!last || last.size >= CHUNK_SIZE) {
        last = makeChunk((last?.id ?? -1) + 1);
        chunks.push(last);
      }
      last.latest.set(same, last.entries.length);
      last.entries.push(entry);
      last.size += sizeOf(entry);
    }
    unsaved.add(last.id);
  }

  /** Lets go of what is too old or too much. Says whether there was any. */
  function trim(now: number) {
    let trimmed = false;
    let size = chunks.reduce((sum, chunk) => sum + chunk.size, 0);
    while (chunks[0]) {
      const [chunk] = chunks;
      const kept = chunk.entries.filter(({ until }) => now - until < LONGEST);
      const isGone = kept.length === 0 || size > MOST;
      if (!isGone && kept.length === chunk.entries.length) break;
      trimmed = true;
      unsaved.add(chunk.id);
      size -= chunk.size;
      if (isGone) {
        chunks.shift();
        continue;
      }
      chunks[0] = makeChunk(chunk.id, kept);
      break;
    }
    return trimmed;
  }

  const publish = () => store.setState({ entries: chunks.flatMap(({ entries }) => entries) });

  const save = Effect.suspend(() => {
    if (!storage || !isLoaded || unsaved.size === 0) return Effect.void;
    const saving = Array.from(unsaved);
    unsaved.clear();
    const [first] = chunks;
    const changes = saving.map((id): StorageChange => {
      const chunk = chunks.find((one) => one.id === id);
      return { ...keyOf(id), value: chunk && JSON.stringify(chunk.entries) };
    });
    const head = first && JSON.stringify({ first: first.id, count: chunks.length });
    return storage.write([...changes, { ...HEAD, value: head }]).pipe(
      // Saved with the next problem. Noting this one would only make another.
      Effect.catch(() => Effect.sync(() => saving.forEach((id) => unsaved.add(id)))),
    );
  });

  /** Takes in what is stored. It is tried again with the next problem if storage can't be read. */
  const load = Effect.gen(function* () {
    if (!storage || isLoaded) return;
    const head = Schema.decodeUnknownOption(Head)(yield* storage.read(HEAD));
    const stored: Array<Chunk> = [];
    if (Option.isSome(head)) {
      const { first, count } = head.value;
      for (let id = first; id < first + count; id += 1) {
        // A damaged one is left out, and later overwritten or removed.
        const entries = Schema.decodeUnknownOption(Entries)(yield* storage.read(keyOf(id)));
        stored.push(
          makeChunk(
            id,
            Option.getOrElse(entries, () => []),
          ),
        );
      }
    }
    const early = chunks.flatMap(({ entries }) => entries);
    chunks = stored;
    unsaved.clear();
    for (const entry of early) keep(entry);
    isLoaded = true;
    publish();
  });

  const settle = lock.withPermit(
    Effect.gen(function* () {
      yield* Effect.ignore(load);
      const arrived = waiting;
      waiting = [];
      for (const { time, noted } of arrived) keep({ time, until: time, times: 1, ...noted });
      const trimmed = trim(yield* Clock.currentTimeMillis);
      if (arrived.length > 0 || trimmed) publish();
      yield* save;
    }),
  );

  const updateMark = Effect.suspend(() => {
    const inUse = !use.leaving && (use.visible || use.playing);
    if (!mark || inUse === marked) return Effect.void;
    marked = inUse;
    return mark.set(inUse);
  });
  const change = (changed: Partial<typeof use>) =>
    Effect.suspend(() => {
      Object.assign(use, changed);
      return updateMark;
    });

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** What no library's message may hold now, such as the account's name. */
    privateWords: () => privateWords?.() ?? [],
    /**
     * Runs something whose problems belong in the record: starting the app, and each command. A failure
     * that nothing in it logged is noted here.
     */
    record: <A, E, R>(work: Effect.Effect<A, E, R>) =>
      Effect.updateService(
        Effect.tapCause(work, (cause) => {
          const error = Cause.squash(cause);
          if (Cause.hasInterruptsOnly(cause) || isNoted(error)) return Effect.void;
          return logProblem("command.unnamed", { error });
        }),
        Logger.CurrentLoggers,
        (loggers: ReadonlySet<Logger.Logger<unknown, unknown>>) => new Set([...loggers, logger]),
      ),
    /**
     * Reads the record and keeps it up to date, until the scope closes. It can be opened again. An app
     * that can't write to storage while it is closed brings its own mark.
     */
    open: Effect.fnUntraced(function* (
      device: StorageService,
      /** What a library's message must not hold, such as the account's name. */
      hidden: () => ReadonlyArray<string>,
      ownMark?: RunMark,
    ) {
      privateWords = hidden;
      storage = yield* openStoredData().pipe(
        Effect.provideService(Storage, device),
        Effect.option,
        Effect.map(Option.getOrUndefined),
      );
      yield* Effect.addFinalizer(() =>
        Effect.andThen(
          change({ leaving: true }),
          Effect.sync(() => {
            mark = undefined;
            storage = undefined;
          }),
        ),
      );
      const opened = storage;
      const start = Effect.gen(function* () {
        if (!opened) return;
        const running = ownMark ?? markIn(opened);
        const wasLeft = yield* running.wasLeft;
        // What an earlier turn of this tab had is stored, and another tab may have added to it.
        chunks = [];
        isLoaded = false;
        yield* Effect.ignore(load);
        if (wasLeft) {
          const time = yield* Clock.currentTimeMillis;
          keep({ time, until: time, times: 1, operation: "app.closed-unexpectedly" });
          publish();
          // Before the mark goes, so that a crash in between can't hide the first one.
          yield* save;
          yield* running.set(false);
        }
        mark = running;
        marked = false;
        yield* change({ leaving: false });
      });
      yield* lock.withPermit(start).pipe(
        Effect.andThen(
          Effect.forever(
            Effect.andThen(
              settle,
              Queue.take(wake).pipe(
                // The oldest entries go also when nothing new goes wrong.
                Effect.timeoutOrElse({ duration: HOUR, orElse: () => Effect.void }),
              ),
            ),
          ),
        ),
        Effect.forkScoped,
      );
    }),
    /** Whether the app shows. Closing while it does, or while it plays, is unexpected. */
    setForeground: (visible: boolean) => change({ visible, ...(visible && { leaving: false }) }),
    /** Follows whether anything plays, until the scope closes. */
    followPlaying: (listening: Pick<StoreApi<ListeningState>, "getState" | "subscribe">) =>
      Stream.callback<boolean>((queue) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const tell = () => Queue.offerUnsafe(queue, isPlaying(listening.getState()));
            tell();
            return listening.subscribe(tell);
          }),
          (unsubscribe) => Effect.sync(unsubscribe),
        ),
      ).pipe(
        Stream.changes,
        Stream.runForEach((playing) => change({ playing })),
        Effect.forkScoped,
        Effect.asVoid,
      ),
    /** The listener closes the app. Nothing after this is unexpected, until it shows again. */
    leave: change({ leaving: true }),
    /**
     * Removes what is about one Source, because the listener disconnected it. Nothing more is noted about
     * it for as long as `isRemoved` says so.
     */
    forgetSource: (kind: SourceKind, isRemoved: () => boolean) =>
      lock.withPermit(
        Effect.gen(function* () {
          removals.set(kind, isRemoved);
          if (storage !== noStorage) yield* load;
          waiting = waiting.filter(({ noted }) => sourceOf(noted) !== kind);
          chunks = chunks.map((chunk) => {
            const kept = chunk.entries.filter((entry) => sourceOf(entry) !== kind);
            if (kept.length === chunk.entries.length) return chunk;
            unsaved.add(chunk.id);
            return makeChunk(chunk.id, kept);
          });
          publish();
          yield* save;
          if (storage !== noStorage && unsaved.size > 0)
            return yield* new StorageFailure({ reason: "unavailable" });
        }),
      ),
    clear: logOperation(
      "command.diagnostics.clear",
      lock.withPermit(
        Effect.gen(function* () {
          yield* load;
          if (storage) {
            const ids = new Set([...unsaved, ...chunks.map(({ id }) => id)]);
            yield* storage.write([
              ...Array.from(ids, (id) => ({ ...keyOf(id), value: undefined })),
              { ...HEAD, value: undefined },
            ]);
          }
          waiting = [];
          chunks = [];
          unsaved.clear();
          publish();
        }),
      ),
    ),
  };
});

export type RunningDiagnostics = Effect.Success<typeof makeDiagnostics>;

export const timeOf = (moment: number) => DateTime.formatIso(DateTime.makeUnsafe(moment));

/** One technical entry, on one line. */
export function describeEntry(
  entry: DiagnosticsEntry,
  nameOf = ({ kind, id }: NonNullable<DiagnosticsEntry["item"]>) => `${kind} ${id}`,
): string {
  const { time, until, times, operation, error, reason, status, source, item, detail } = entry;
  return [
    until === time ? timeOf(time) : `${timeOf(time)} – ${timeOf(until)}`,
    ...(times > 1 ? [`${times}×`] : []),
    operation,
    ...(error === undefined ? [] : [error]),
    ...(reason === undefined ? [] : [reason]),
    ...(status === undefined ? [] : [`HTTP ${status}`]),
    ...(source === undefined ? [] : [source]),
    ...(item ? [nameOf(item)] : []),
    ...(detail === undefined ? [] : [detail]),
  ].join(" · ");
}
