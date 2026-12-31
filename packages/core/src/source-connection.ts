import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { logOperation, logProblem } from "./observability.ts";
import type { Medium } from "./player.ts";
import { SourceFailure, type SourceAccountConnection, type SourceSignIn } from "./sources.ts";
import {
  noStorage,
  SecureStorageFailure,
  Storage,
  type SecureStorageService,
  type StorageService,
  type SourceKind,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const AddressRecord = Schema.Struct({ address: Schema.String, username: Schema.String });
const BrowserRecord = Schema.fromJsonString(AddressRecord);
const DeviceRecord = Schema.fromJsonString(
  Schema.Struct({ ...AddressRecord.fields, session: Schema.String }),
);
const LastReachedRecord = Schema.fromJsonString(
  Schema.Struct({ ...AddressRecord.fields, time: Schema.Finite }),
);
export type SourceDetails = typeof AddressRecord.Type;
export const isSameAccount = (one: SourceDetails, other: SourceDetails) =>
  one.address === other.address && one.username === other.username;
type Reachability = {
  readonly failure: SourceFailure["reason"] | undefined;
  readonly lastReached: number | undefined;
  readonly showInLibrary: boolean;
  readonly checking: boolean;
};

export type ReportSourceWork = (
  owner: SourceDetails,
  work: "favourites" | "playlists" | "bookmarks" | "up-next" | "dismissals" | "positions",
  waiting: number,
) => void;

export type ReportLibraryProblem = (
  owner: SourceDetails,
  library: "music" | "books" | "shows",
  problem: SourceFailure["reason"] | undefined,
) => void;

export type SourceStatus = {
  readonly source?: SourceDetails | undefined;
  readonly remembered?: SourceDetails;
  readonly storageUnavailable: boolean;
  readonly reachability?: Reachability;
  readonly pendingEdits?: number;
  readonly pendingPositions?: number;
};

export const sourceCanOpenApp = (status: SourceStatus | undefined) =>
  status?.source !== undefined || status?.reachability?.failure === "sign-in-required";

export function libraryStatusReason(status: SourceStatus | undefined, onHome = false) {
  const reachability = status?.reachability;
  return reachability?.showInLibrary || (onHome && reachability?.failure === "sign-in-required")
    ? reachability?.failure
    : undefined;
}

export const sourceKindOf = (medium: Medium): SourceKind =>
  medium === "music" ? "music" : "books-and-shows";

const quietFor = 10_000;
const checkEvery = "10 seconds";
const reached = (lastReached: number | undefined): Reachability => ({
  lastReached,
  failure: undefined,
  showInLibrary: false,
  checking: false,
});

/** Each account the connection signs in to, and undefined when it is signed out. */
export const accountsOf = (connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">) =>
  Stream.callback<SourceDetails | undefined>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        Queue.offerUnsafe(queue, connection.getState().source);
        return connection.subscribe(({ source }, before) => {
          if (source !== before.source) Queue.offerUnsafe(queue, source);
        });
      }),
      (unsubscribe) => Effect.sync(unsubscribe),
    ),
  ).pipe(Stream.changes);

type ParseAddress = (address: string) => {
  readonly protocol: string;
  readonly hostname: string;
  readonly username: string;
  readonly password: string;
  readonly href: string;
};

function sourceAddress(raw: string, parse: ParseAddress) {
  const address = raw.trim();
  if (!/^https?:\/\//iu.test(address) || /[?#\\@\s]/u.test(address)) {
    return Effect.fail(new SourceFailure({ reason: "invalid-address" }));
  }
  return Effect.try({
    try: () => parse(address),
    catch: () => new SourceFailure({ reason: "invalid-address" }),
  }).pipe(
    Effect.flatMap(({ protocol, hostname, username, password, href }) =>
      hostname && !username && !password && (protocol === "http:" || protocol === "https:")
        ? Effect.succeed({ address: href.replace(/\/+$/u, ""), cleartext: protocol === "http:" })
        : Effect.fail(new SourceFailure({ reason: "invalid-address" })),
    ),
  );
}

/** Runs in the app's scope, or the browser tab's turn. Secrets only enter secure storage. */
export const startSourceConnection = Effect.fnUntraced(function* (
  kind: SourceKind,
  source: SourceAccountConnection,
  parse: ParseAddress,
  persistence:
    | { readonly local: StorageService }
    | { readonly device: SecureStorageService; readonly localStatus?: StorageService },
  isOnline: () => boolean = () => true,
) {
  const scope = yield* Effect.scope;
  // Keep the browser keys used by existing installs.
  const record = {
    area: "settings",
    key: kind === "music" ? "navidrome" : "audiobookshelf",
  } as const;
  const lastReachedKey = { ...record, key: `${record.key}/last-reached` };
  const lock = yield* Semaphore.make(1);
  const wake = yield* Queue.sliding<void>(1);
  const wakeWork = yield* Queue.sliding<void>(1);
  const checkAgain = Effect.andThen(
    Queue.offer(wake, undefined),
    Effect.asVoid(Queue.offer(wakeWork, undefined)),
  );
  const store = createStore<SourceStatus>(() => ({ storageUnavailable: false }));
  const pending = new Map<Parameters<ReportSourceWork>[1], number>();
  const reportPending: ReportSourceWork = (owner, work, waiting) => {
    const { source: signedIn, remembered } = store.getState();
    const current = signedIn ?? remembered;
    if (!current || !isSameAccount(current, owner) || pending.get(work) === waiting) return;
    pending.set(work, waiting);
    const pendingPositions = pending.get("positions") ?? 0;
    const pendingEdits =
      Array.from(pending.values()).reduce((sum, count) => sum + count, 0) - pendingPositions;
    store.setState({ pendingEdits, pendingPositions });
  };
  const libraryProblems = new Map<Parameters<ReportLibraryProblem>[1], SourceFailure["reason"]>();
  const reportLibraryProblem: ReportLibraryProblem = (owner, library, problem) => {
    if (store.getState().source !== owner) return;
    // An item or a particular request can be refused while the Source is reachable.
    const sourceProblem =
      problem === "offline" ||
      problem === "unreachable" ||
      problem === "server-error" ||
      problem === "untrusted-certificate" ||
      problem === "unsupported-version"
        ? problem
        : undefined;
    if (libraryProblems.get(library) === sourceProblem) return;
    if (sourceProblem) libraryProblems.set(library, sourceProblem);
    else libraryProblems.delete(library);
    Queue.offerUnsafe(wake, undefined);
  };
  const noteProblem = (error: SourceFailure) =>
    Effect.annotateLogs(logProblem("source.check", { error }), { source: kind });
  yield* Effect.addFinalizer(() => Effect.ignore(source.disconnect));

  const deviceStorage = "local" in persistence ? persistence.local : persistence.localStatus;
  const statusStorage =
    deviceStorage &&
    (yield* openStoredData().pipe(
      Effect.provideService(Storage, deviceStorage),
      Effect.option,
      Effect.map(Option.getOrUndefined),
    ));
  const local = "local" in persistence ? (statusStorage ?? noStorage) : undefined;
  const lastCheck = statusStorage
    ? Option.getOrUndefined(
        Schema.decodeUnknownOption(LastReachedRecord)(
          Option.getOrUndefined(yield* Effect.option(statusStorage.read(lastReachedKey))),
        ),
      )
    : undefined;
  const lastReachedFor = (details: SourceDetails) =>
    lastCheck && isSameAccount(lastCheck, details) ? lastCheck.time : undefined;
  const keepLastReached = (details: SourceDetails, time: number) =>
    statusStorage
      ? Effect.ignore(
          statusStorage.write([{ ...lastReachedKey, value: JSON.stringify({ ...details, time }) }]),
        )
      : Effect.void;
  const saveOnDevice = (
    device: SecureStorageService,
    details: SourceDetails,
    session: Redacted.Redacted,
  ) =>
    Schema.encodeEffect(DeviceRecord)({ ...details, session: Redacted.value(session) }).pipe(
      Effect.mapError(() => new SecureStorageFailure({ reason: "unavailable" })),
      Effect.flatMap((stored) => device.write(kind, Redacted.make(stored))),
    );

  const rejectSignIn = Effect.fnUntraced(function* (details: SourceDetails) {
    const { source: current, reachability } = store.getState();
    if (current !== details) return;
    store.setState({
      source: undefined,
      remembered: details,
      reachability: { ...reached(reachability?.lastReached), failure: "sign-in-required" },
    });
    // A server also rejects a session that only has to be renewed, so its reply alone says little.
    yield* noteProblem(new SourceFailure({ reason: "sign-in-required" }));
  });

  const noAnswer = () => new SourceFailure({ reason: isOnline() ? "unreachable" : "offline" });
  const check = source.checkReachability.pipe(
    // A LAN Source can still answer when the device reports it is offline.
    Effect.mapError((error) => (error.reason === "unreachable" ? noAnswer() : error)),
    Effect.timeoutOrElse({
      duration: quietFor,
      orElse: () => Effect.fail(noAnswer()),
    }),
    Effect.tapError((error) =>
      error.reason === "sign-in-required" ? Effect.void : noteProblem(error),
    ),
  );

  const keep = (details: SourceDetails) =>
    Effect.scoped(
      Effect.gen(function* () {
        const reveal = yield* FiberHandle.make<void, never>();
        if (source.maintainSession) {
          yield* source.maintainSession.pipe(
            Effect.catch(({ reason }) =>
              reason === "sign-in-required" ? rejectSignIn(details) : Effect.void,
            ),
            Effect.forkScoped,
          );
        }
        const initial = store.getState().reachability;
        let lastReached = initial?.lastReached;
        let after: number | typeof checkEvery = initial?.checking ? 0 : checkEvery;
        let delay = 1000;
        while (store.getState().source === details) {
          if (after !== 0) {
            yield* Queue.take(wake).pipe(
              Effect.timeoutOrElse({ duration: after, orElse: () => Effect.void }),
            );
          }
          const started = yield* Clock.currentTimeMillis;
          const result = yield* Effect.raceFirst(
            Effect.result(check),
            Effect.as(Queue.take(wake), undefined),
          );
          if (store.getState().source !== details) return;
          if (result === undefined) {
            after = 0;
            delay = 1000;
            continue;
          }
          const now = yield* Clock.currentTimeMillis;
          const reason = Result.isFailure(result)
            ? result.failure.reason
            : libraryProblems.values().next().value;
          const before = store.getState().reachability;
          if (reason === undefined) {
            yield* FiberHandle.clear(reveal);
            lastReached = now;
            store.setState({ reachability: reached(now) });
            if (before?.failure !== undefined) yield* Queue.offer(wakeWork, undefined);
            yield* keepLastReached(details, now);
            after = checkEvery;
            delay = 1000;
          } else {
            if (reason === "sign-in-required") {
              yield* rejectSignIn(details);
              return;
            }
            const first = before?.failure === undefined;
            const remaining = quietFor - (now - started);
            store.setState({
              reachability: {
                lastReached,
                failure: reason,
                showInLibrary: before?.showInLibrary === true || (first && remaining <= 0),
                checking: false,
              },
            });
            if (first && remaining > 0) {
              yield* FiberHandle.run(
                reveal,
                Effect.sleep(remaining).pipe(
                  Effect.andThen(
                    Effect.sync(() => {
                      const { source: current, reachability } = store.getState();
                      if (current === details && reachability?.failure !== undefined) {
                        store.setState({ reachability: { ...reachability, showInLibrary: true } });
                      }
                    }),
                  ),
                ),
              );
            }
            after = delay;
            delay = Math.min(delay * 2, 300_000);
          }
        }
      }),
    );

  if (local) {
    const saved = yield* Effect.option(local.read(record));
    const decoded = Schema.decodeUnknownOption(BrowserRecord)(Option.getOrUndefined(saved));
    if (Option.isSome(decoded)) {
      store.setState({
        remembered: decoded.value,
        reachability: reached(lastReachedFor(decoded.value)),
      });
    }
  } else if ("device" in persistence) {
    const saved = yield* Effect.option(persistence.device.read(kind));
    if (Option.isNone(saved)) store.setState({ storageUnavailable: true });
    const credential = Option.getOrUndefined(saved);
    if (credential) {
      const decoded = Schema.decodeOption(DeviceRecord)(Redacted.value(credential));
      if (Option.isSome(decoded)) {
        const { address, username, session } = decoded.value;
        const details = { address, username };
        const { device } = persistence;
        const restored = yield* Effect.option(
          source.restore(address, Redacted.make(session), (next) =>
            saveOnDevice(device, details, next),
          ),
        );
        if (Option.isSome(restored)) {
          store.setState({
            source: details,
            remembered: details,
            reachability: { ...reached(lastReachedFor(details)), checking: true },
          });
        } else store.setState({ remembered: details });
      }
    }
  }

  const signIn = (raw: string, credentials: SourceSignIn, confirmedAddress?: string) =>
    logOperation(
      "command.sources.sign-in",
      lock.withPermit(
        Effect.gen(function* () {
          if (store.getState().source) return;
          const { address, cleartext } = yield* sourceAddress(raw, parse);
          if (cleartext && raw !== confirmedAddress) {
            return yield* new SourceFailure({ reason: "http-confirmation-required" });
          }
          let details: SourceDetails | undefined;
          let saved = true;
          yield* source.signIn(address, credentials, (session) =>
            Effect.gen(function* () {
              const username = source.accountName(session);
              if (!username) return yield* new SecureStorageFailure({ reason: "unavailable" });
              const account = { address, username };
              if ("device" in persistence) {
                yield* saveOnDevice(persistence.device, account, session);
              } else if (local && !details) {
                const value = yield* Schema.encodeEffect(BrowserRecord)(account).pipe(Effect.orDie);
                saved = Option.isSome(yield* Effect.option(local.write([{ ...record, value }])));
              }
              details = account;
            }),
          );
          if (details) {
            const now = yield* Clock.currentTimeMillis;
            yield* keepLastReached(details, now);
            const before = store.getState().remembered;
            const same = before !== undefined && isSameAccount(before, details);
            if (!same) pending.clear();
            libraryProblems.clear();
            store.setState({
              source: details,
              remembered: details,
              storageUnavailable: !saved,
              reachability: reached(now),
              ...(!same && { pendingEdits: 0, pendingPositions: 0 }),
            });
          }
        }),
      ),
    ).pipe(
      Effect.annotateLogs({ source: kind }),
      Effect.forkIn(scope),
      Effect.flatMap(Fiber.join),
      Effect.catchCauseIf(Cause.hasInterruptsOnly, () =>
        Effect.fail(new SourceFailure({ reason: "unreachable" })),
      ),
    );

  yield* accountsOf(store).pipe(
    Stream.switchMap((owner) => (owner ? Stream.fromEffectDrain(keep(owner)) : Stream.empty)),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return {
    state: { subscribe: store.subscribe, getState: store.getState },
    signIn,
    retry: logOperation("command.sources.retry", checkAgain),
    checkAgain,
    reportPending,
    reportLibraryProblem,
    followRetries: (refresh: Effect.Effect<void>) =>
      Effect.forever(Effect.andThen(Queue.take(wakeWork), refresh)).pipe(
        Effect.forkScoped,
        Effect.asVoid,
      ),
  };
});

export type RunningSourceConnection = Effect.Success<ReturnType<typeof startSourceConnection>>;
export type SourceConnections = Readonly<Record<SourceKind, RunningSourceConnection>>;

export const otherSourceKind = (kind: SourceKind): SourceKind =>
  kind === "music" ? "books-and-shows" : "music";

export const firstSourceKind = (
  music: SourceDetails | undefined,
  spoken: SourceDetails | undefined,
): SourceKind => (music || !spoken ? "music" : "books-and-shows");

/** The library opens on the Medium last browsed, or on the first one if that is no longer connected. */
export const mediumToBrowse = (
  mediums: ReturnType<typeof connectedMediums>,
  last: ReturnType<typeof connectedMediums>[number],
) => mediums.find((connected) => connected === last) ?? mediums[0];

export function connectedMediums(
  music: SourceDetails | undefined,
  spoken: SourceDetails | undefined,
) {
  const musicMediums = music ? (["music"] as const) : [];
  const spokenMediums = spoken ? (["audiobook", "podcast"] as const) : [];
  return [...musicMediums, ...spokenMediums];
}
