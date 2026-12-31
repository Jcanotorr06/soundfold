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
import { logOperation, Problem } from "./observability.ts";
import type { SourceStatus } from "./source-connection.ts";
import { Storage, type StorageChange, type StorageKey, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";
import { stripMessage } from "./strip-message.ts";

const HOUR = 3_600_000;
const LONGEST = 7 * 24 * HOUR;
/** Counted in bytes, as the files of a database hold them. */
const MOST = 5_000_000;
/** Few enough in a record that writing one for each problem costs little. */
const RECORD_SIZE = 32_000;
/** Retries are at most 5 minutes apart, so a problem that goes on stays one entry. */
const TOGETHER = 600_000;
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
/** Which numbered records there are. */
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

/** At most four bytes for any sign outside of ASCII. */
const sizeOf = (entry: DiagnosticsEntry) =>
  JSON.stringify(entry).replaceAll(/[^\u0020-\u007e]/gu, "four").length + 1;
/** Everything but when. */
const sameness = ({ time: _time, until: _until, times: _times, ...rest }: DiagnosticsEntry) =>
  JSON.stringify(rest);

interface Record {
  readonly id: number;
  readonly entries: Array<DiagnosticsEntry>;
  /** Where the latest entry about each problem is. */
  readonly latest: Map<string, number>;
  size: number;
}

const makeRecord = (id: number, entries: ReadonlyArray<DiagnosticsEntry> = []): Record => ({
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
  let waiting: Array<{ readonly time: number; readonly noted: Noted }> = [];
  let records: Array<Record> = [];
  let storage: StorageService | undefined;
  /** The records that storage doesn't have as they are now, also those that are gone. */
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
    waiting.push({
      time: date.getTime(),
      noted: {
        operation,
        ...(error !== undefined && { error }),
        ...(reason !== undefined && { reason }),
        ...(status !== undefined && { status }),
        ...((source === "music" || source === "books-and-shows") && { source }),
        ...(item && { item: { kind: item.kind, id: item.id } }),
        ...(said && {
          detail: stripMessage(said.message, [...said.hide, ...(privateWords?.() ?? [])]),
        }),
      },
    });
    Queue.offerUnsafe(wake, undefined);
  });

  function keep(time: number, noted: Noted) {
    const entry = { time, until: time, times: 1, ...noted };
    let last = records.at(-1);
    const same = sameness(entry);
    const at = last?.latest.get(same) ?? -1;
    const before = last?.entries[at];
    if (last && before && Math.abs(time - before.until) <= TOGETHER) {
      const now = { ...before, until: time, times: before.times + 1 };
      last.entries[at] = now;
      last.size += sizeOf(now) - sizeOf(before);
    } else {
      if (!last || last.size >= RECORD_SIZE) {
        last = makeRecord((last?.id ?? -1) + 1);
        records.push(last);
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
    let size = records.reduce((sum, record) => sum + record.size, 0);
    while (records[0]) {
      const [record] = records;
      const kept = record.entries.filter(({ until }) => now - until < LONGEST);
      const isGone = kept.length === 0 || size > MOST;
      if (!isGone && kept.length === record.entries.length) break;
      trimmed = true;
      unsaved.add(record.id);
      size -= record.size;
      if (isGone) {
        records.shift();
        continue;
      }
      records[0] = makeRecord(record.id, kept);
      break;
    }
    return trimmed;
  }

  const publish = () => store.setState({ entries: records.flatMap(({ entries }) => entries) });

  const save = Effect.suspend(() => {
    if (!storage || unsaved.size === 0) return Effect.void;
    const saving = Array.from(unsaved);
    unsaved.clear();
    const [first] = records;
    const changes = saving.map((id): StorageChange => {
      const record = records.find((one) => one.id === id);
      return { ...keyOf(id), value: record && JSON.stringify(record.entries) };
    });
    const head = first && JSON.stringify({ first: first.id, count: records.length });
    return storage.write([...changes, { ...HEAD, value: head }]).pipe(
      // Saved with the next problem. Noting this one would only make another.
      Effect.catch(() => Effect.sync(() => saving.forEach((id) => unsaved.add(id)))),
    );
  });

  const settle = lock.withPermit(
    Effect.gen(function* () {
      const arrived = waiting;
      waiting = [];
      for (const { time, noted } of arrived) keep(time, noted);
      const trimmed = trim(yield* Clock.currentTimeMillis);
      if (arrived.length > 0 || trimmed) publish();
      yield* save;
    }),
  );

  const load = Effect.fnUntraced(function* (opened: StorageService) {
    records = [];
    unsaved.clear();
    const head = Schema.decodeUnknownOption(Head)(
      Option.getOrUndefined(yield* Effect.option(opened.read(HEAD))),
    );
    if (Option.isNone(head)) return;
    const { first, count } = head.value;
    for (let id = first; id < first + count; id += 1) {
      const stored = Option.getOrUndefined(yield* Effect.option(opened.read(keyOf(id))));
      // What can't be read is left out, and later overwritten or removed.
      const entries = Option.getOrElse(Schema.decodeUnknownOption(Entries)(stored), () => []);
      records.push(makeRecord(id, entries));
    }
    publish();
  });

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
    /** Runs something whose problems belong in the record: starting the app, and each command. */
    record: <A, E, R>(work: Effect.Effect<A, E, R>) =>
      Effect.updateService(
        work,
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
        yield* load(opened);
        if (wasLeft) {
          keep(yield* Clock.currentTimeMillis, { operation: "app.closed-unexpectedly" });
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
    clear: logOperation(
      "command.diagnostics.clear",
      lock.withPermit(
        Effect.gen(function* () {
          if (storage) {
            const ids = new Set([...unsaved, ...records.map(({ id }) => id)]);
            yield* storage.write([
              ...Array.from(ids, (id) => ({ ...keyOf(id), value: undefined })),
              { ...HEAD, value: undefined },
            ]);
          }
          waiting = [];
          records = [];
          unsaved.clear();
          publish();
        }),
      ),
    ),
  };
});

const timeOf = (moment: number) => DateTime.formatIso(DateTime.makeUnsafe(moment));

/** One technical entry, on one line. */
export function describeEntry(entry: DiagnosticsEntry): string {
  const { time, until, times, operation, error, reason, status, source, item, detail } = entry;
  return [
    until === time ? timeOf(time) : `${timeOf(time)} – ${timeOf(until)}`,
    ...(times > 1 ? [`${times}×`] : []),
    operation,
    ...(error === undefined ? [] : [error]),
    ...(reason === undefined ? [] : [reason]),
    ...(status === undefined ? [] : [`HTTP ${status}`]),
    ...(source === undefined ? [] : [source]),
    ...(item ? [`${item.kind} ${item.id}`] : []),
    ...(detail === undefined ? [] : [detail]),
  ].join(" · ");
}
