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
  type StorageFailure,
  type StorageService,
  type SourceKind,
} from "./storage.ts";
import { makeSourceStorage } from "./source-storage.ts";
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
  /** From the start of the app, or the listener's own request, until the server has answered or failed to. */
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
  /** Goes up each time an account's data was removed from this device. */
  readonly removals?: number;
};

/** The account of a Source, also while it has to sign in again. */
export const accountOf = (status: SourceStatus | undefined) => status?.source ?? status?.remembered;

/** Whether this is the account of a Source, also while it has to sign in again. */
export const isAccountOf = (status: SourceStatus, owner: SourceDetails) => {
  const account = accountOf(status);
  return account !== undefined && isSameAccount(account, owner);
};

export const sourceCanOpenApp = (status: SourceStatus | undefined) =>
  status?.source !== undefined || status?.reachability?.failure === "sign-in-required";

/** The account that the app is open for, also when its sign-in was rejected before anything else started. */
export const openAccountOf = (status: SourceStatus | undefined) =>
  sourceCanOpenApp(status) ? accountOf(status) : undefined;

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

/**
 * Each account the connection signs in to, undefined when it is signed out, and "removed" when nothing of
 * the one before may stay on the device.
 */
export const accountChangesOf = (
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
) =>
  Stream.callback<SourceDetails | "removed" | undefined>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        Queue.offerUnsafe(queue, connection.getState().source);
        return connection.subscribe(({ source, removals }, before) => {
          if (removals !== before.removals) Queue.offerUnsafe(queue, "removed");
          if (removals === before.removals ? source !== before.source : source)
            Queue.offerUnsafe(queue, source);
        });
      }),
      (unsubscribe) => Effect.sync(unsubscribe),
    ),
  ).pipe(Stream.changes);

/** Each account the connection signs in to, and undefined when it is signed out. */
export const accountsOf = (connection: Parameters<typeof accountChangesOf>[0]) =>
  accountChangesOf(connection).pipe(
    Stream.map((change) => (change === "removed" ? undefined : change)),
    Stream.changes,
  );

type ParseAddress = (address: string) => {
  readonly protocol: string;
  readonly hostname: string;
  readonly username: string;
  readonly password: string;
  readonly href: string;
};

/** Whether the listener typed an address without a scheme. It is then taken to be HTTPS, and never HTTP. */
export const lacksScheme = (address: string) =>
  !/^(?:https?:|[a-z][a-z\d+.-]*:\/\/)/iu.test(address.trim());

function sourceAddress(raw: string, parse: ParseAddress) {
  const address = lacksScheme(raw) ? `https://${raw.trim()}` : raw.trim();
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
  persistence: (
    | { readonly local: StorageService }
    | { readonly device: SecureStorageService; readonly localStatus?: StorageService }
  ) & {
    /**
     * Removes what others keep of the Source: its covers, the files of its Downloads and its entries in
     * the diagnostics record.
     * `isRemoved` stays true until an account is connected again.
     */
    readonly removeRest?: (
      kind: SourceKind,
      isRemoved: () => boolean,
    ) => Effect.Effect<void, StorageFailure>;
  },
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
  const own = yield* makeSourceStorage(kind, deviceStorage ?? noStorage);
  const statusStorage =
    deviceStorage &&
    (yield* openStoredData().pipe(
      Effect.provideService(Storage, deviceStorage),
      Effect.option,
      Effect.map(Option.getOrUndefined),
    ));
  const local = "local" in persistence ? (statusStorage ?? noStorage) : undefined;
  let lastCheck = statusStorage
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
  const savingCredentials = yield* Semaphore.make(1);
  /** The account whose session is saved now. One that is being renewed can arrive after it was removed. */
  let savedAccount: SourceDetails | undefined;
  const saveOnDevice = (
    device: SecureStorageService,
    details: SourceDetails,
    session: Redacted.Redacted,
  ) =>
    Schema.encodeEffect(DeviceRecord)({ ...details, session: Redacted.value(session) }).pipe(
      Effect.mapError(() => new SecureStorageFailure({ reason: "unavailable" })),
      Effect.flatMap((stored) =>
        savingCredentials.withPermit(
          Effect.suspend(() =>
            savedAccount === details
              ? device.write(kind, Redacted.make(stored))
              : Effect.fail(new SecureStorageFailure({ reason: "unavailable" })),
          ),
        ),
      ),
    );

  /** Removes what is stored of every account that this Source had, or nothing. */
  const eraseStored = own.erase([record, lastReachedKey]).pipe(
    // Without storage, nothing was saved either.
    Effect.catch((error) => (statusStorage ? Effect.fail(error) : Effect.void)),
    Effect.mapError(() => new SourceFailure({ reason: "removal-failed" })),
    Effect.tap(() =>
      Effect.sync(() => {
        lastCheck = undefined;
        pending.clear();
        libraryProblems.clear();
      }),
    ),
  );
  const removeRest =
    persistence.removeRest?.(kind, () => accountOf(store.getState()) === undefined) ?? Effect.void;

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
    const stored = yield* Effect.option(local.read(record));
    const decoded = Schema.decodeUnknownOption(BrowserRecord)(Option.getOrUndefined(stored));
    if (Option.isSome(decoded)) {
      store.setState({
        remembered: decoded.value,
        reachability: reached(lastReachedFor(decoded.value)),
      });
    }
  } else if ("device" in persistence) {
    const stored = yield* Effect.option(persistence.device.read(kind));
    if (Option.isNone(stored)) {
      // Its data is still here, so another account has to ask before it takes its place.
      const remembered = lastCheck && { address: lastCheck.address, username: lastCheck.username };
      store.setState({ storageUnavailable: true, ...(remembered && { remembered }) });
    }
    const credential = Option.getOrUndefined(stored);
    if (credential) {
      const decoded = Schema.decodeOption(DeviceRecord)(Redacted.value(credential));
      if (Option.isSome(decoded)) {
        const { address, username, session } = decoded.value;
        const details = { address, username };
        const { device } = persistence;
        savedAccount = details;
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

  /** Ends even if the screen that asked for it has gone. */
  const inScope = <A>(work: Effect.Effect<A, SourceFailure>) =>
    lock.withPermit(work).pipe(
      Effect.annotateLogs({ source: kind }),
      Effect.forkIn(scope),
      Effect.flatMap(Fiber.join),
      Effect.catchCauseIf(Cause.hasInterruptsOnly, () =>
        Effect.fail(new SourceFailure({ reason: "unreachable" })),
      ),
    );

  const signIn = (
    raw: string,
    credentials: SourceSignIn,
    confirmedAddress?: string,
    /** The account whose data the listener agreed to lose, if this is another one. */
    replaces?: SourceDetails,
  ) =>
    inScope(
      logOperation(
        "command.sources.sign-in",
        Effect.gen(function* () {
          if (store.getState().source) return;
          const { address, cleartext } = yield* sourceAddress(raw, parse);
          if (cleartext && raw !== confirmedAddress) {
            return yield* new SourceFailure({ reason: "http-confirmation-required" });
          }
          const { remembered: before, removals = 0 } = store.getState();
          let details: SourceDetails | undefined;
          const outcome = { isKept: true, isReplaced: false };
          /** Why the server's yes isn't enough. */
          let refusal: SourceFailure | undefined;
          const refuse = (failure: SourceFailure) => {
            refusal = failure;
            return new SecureStorageFailure({ reason: "unavailable" });
          };
          yield* source
            .signIn(address, credentials, (session) =>
              Effect.gen(function* () {
                const username = source.accountName(session);
                if (!username) return yield* new SecureStorageFailure({ reason: "unavailable" });
                const account = details ?? { address, username };
                if (!details && before && !isSameAccount(before, account)) {
                  if (!replaces || !isSameAccount(before, replaces))
                    return yield* refuse(
                      new SourceFailure({ reason: "replacement-confirmation-required" }),
                    );
                  yield* Effect.mapError(eraseStored, refuse);
                  outcome.isReplaced = true;
                }
                if ("device" in persistence) {
                  // Not when the session is renewed, which can end after the account was removed.
                  if (!details) savedAccount = account;
                  yield* saveOnDevice(persistence.device, account, session);
                } else if (local && !details) {
                  const value = yield* Schema.encodeEffect(BrowserRecord)(account).pipe(
                    Effect.orDie,
                  );
                  outcome.isKept = Option.isSome(
                    yield* Effect.option(local.write([{ ...record, value }])),
                  );
                }
                details = account;
              }),
            )
            .pipe(
              Effect.mapError((error) => refusal ?? error),
              // The old account's data has gone, whether or not the new one could be saved.
              Effect.tapError(() =>
                outcome.isReplaced
                  ? Effect.andThen(
                      Effect.sync(() => forgetAccount(before)),
                      Effect.ignore(removeRest),
                    )
                  : Effect.void,
              ),
            );
          if (!details) return;
          // Before the new account is known, or this could remove what is already kept of it. What it
          // can't remove now goes once the new account's covers open, or the next problem is noted.
          if (outcome.isReplaced) yield* Effect.ignore(removeRest);
          const now = yield* Clock.currentTimeMillis;
          yield* keepLastReached(details, now);
          const same = before !== undefined && isSameAccount(before, details);
          if (!same) pending.clear();
          libraryProblems.clear();
          own.use();
          store.setState({
            source: details,
            remembered: details,
            storageUnavailable: !outcome.isKept,
            reachability: reached(now),
            ...(!same && { pendingEdits: 0, pendingPositions: 0 }),
            ...(outcome.isReplaced && { removals: removals + 1 }),
          });
        }),
      ),
    );

  /** Leaves nothing in the state but the account, if that still has to be removed. */
  function forgetAccount(remembered?: SourceDetails) {
    const { storageUnavailable, removals = 0 } = store.getState();
    store.setState(
      { storageUnavailable, removals: removals + 1, ...(remembered && { remembered }) },
      true,
    );
  }

  /**
   * Removes everything of this Source from the device, also what earlier accounts left. If that fails, the
   * account stays, so that the listener can try again.
   */
  const disconnect = inScope(
    logOperation(
      "command.sources.disconnect",
      Effect.gen(function* () {
        const account = accountOf(store.getState());
        if (!account) return;
        yield* eraseStored;
        const removed = yield* "device" in persistence
          ? savingCredentials.withPermit(
              Effect.suspend(() => {
                savedAccount = undefined;
                return Effect.result(persistence.device.write(kind, undefined));
              }),
            )
          : Effect.succeed(Result.succeed(undefined));
        const rest = yield* Effect.result(removeRest);
        const isLeft = Result.isFailure(removed) || Result.isFailure(rest);
        forgetAccount(isLeft ? account : undefined);
        // It can't go on without its data, and this keeps it in Settings.
        if (isLeft)
          store.setState({ reachability: { ...reached(undefined), failure: "sign-in-required" } });
        yield* Effect.ignore(source.disconnect);
        if (isLeft) return yield* new SourceFailure({ reason: "removal-failed" });
      }).pipe(Effect.uninterruptible),
    ),
  );

  yield* accountsOf(store).pipe(
    Stream.switchMap((owner) => (owner ? Stream.fromEffectDrain(keep(owner)) : Stream.empty)),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return {
    state: { subscribe: store.subscribe, getState: store.getState },
    serverVersion: () => source.serverVersion?.(),
    /** Before the system may stop the app, because a renewed session that isn't saved can be lost. */
    sessionSaved: source.sessionSaved ?? Effect.void,
    /** Where whatever holds data of this Source keeps it, so that Disconnect can remove all of it. */
    storage: own.storage,
    signIn,
    disconnect,
    retry: logOperation(
      "command.sources.retry",
      Effect.suspend(() => {
        const { source: current, reachability } = store.getState();
        if (current && reachability)
          store.setState({ reachability: { ...reachability, checking: true } });
        return checkAgain;
      }),
    ),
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

/** The Source to sign in to again without asking which, if the device remembers just one. */
export const onlyRemembered = (
  music: SourceDetails | undefined,
  spoken: SourceDetails | undefined,
): SourceKind | undefined =>
  music && spoken ? undefined : music ? "music" : spoken && "books-and-shows";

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
