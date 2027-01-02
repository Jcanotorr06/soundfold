import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { logProblem } from "./observability.ts";
import {
  isOnlyHere,
  LOST_DOWNLOADS,
  StorageFailure,
  type StorageArea,
  type StorageChange,
  type StorageService,
} from "./storage.ts";

/** All but the library, which is read from the servers again. */
const KEPT: ReadonlyArray<StorageArea> = [
  "format",
  "settings",
  "places",
  "pending-edits",
  "downloads",
  "diagnostics",
];

/** Reads what can still be read, and says whether any of what is only here couldn't be. */
const salvage = Effect.fnUntraced(function* (storage: StorageService) {
  const records: Array<StorageChange> = [];
  let isLost = false;
  let areDownloadsLost = false;
  for (const area of KEPT) {
    const lose = () => {
      if (isOnlyHere(area)) isLost = true;
      if (area === "downloads") areDownloadsLost = true;
    };
    const keys = yield* Effect.orElseSucceed(storage.keys(area), () => undefined);
    if (!keys) lose();
    for (const key of keys ?? []) {
      yield* Effect.match(storage.read({ area, key }), {
        onSuccess: (value) => records.push({ area, key, value }),
        onFailure: lose,
      });
    }
  }
  return { records, isLost, areDownloadsLost };
});

/**
 * Opens storage that can be damaged as a whole, such as a database file. It is then removed and begun
 * again with what could still be read. That happens once at most, as doing it again wouldn't help.
 */
export const openRecoverableStorage = Effect.fnUntraced(function* (
  file: {
    readonly open: Effect.Effect<StorageService, StorageFailure, Scope.Scope>;
    /** Only used while it isn't open. */
    readonly remove: Effect.Effect<void, StorageFailure>;
  },
  /** Tells the listener that Places or unsent edits may be gone. */
  tellLost: Effect.Effect<void>,
) {
  const parent = yield* Effect.scope;
  // So that nothing uses it while it is replaced.
  const lock = yield* Semaphore.make(1);
  let opened: { readonly storage: StorageService; readonly scope: Scope.Closeable } | undefined;
  let wasRebuilt = false;

  const open = Effect.gen(function* () {
    const scope = yield* Scope.fork(parent);
    const storage = yield* Scope.provide(file.open, scope).pipe(
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
    );
    opened = { storage, scope };
    return storage;
  });

  const rebuild = Effect.gen(function* () {
    wasRebuilt = true;
    yield* logProblem("storage.rebuild", { error: new StorageFailure({ reason: "damaged" }) });
    // What can't even be opened may have held anything.
    const { records, isLost, areDownloadsLost } = opened
      ? yield* salvage(opened.storage)
      : { records: [], isLost: true, areDownloadsLost: true };
    if (areDownloadsLost)
      for (const lost of Object.values(LOST_DOWNLOADS)) records.push({ ...lost, value: "true" });
    if (opened) yield* Scope.close(opened.scope, Exit.void);
    opened = undefined;
    const hadOnlyHere = records.some(({ area }) => isOnlyHere(area));
    yield* Effect.gen(function* () {
      yield* file.remove;
      yield* (yield* open).write(records);
    }).pipe(Effect.onError(() => (isLost || hadOnlyHere ? tellLost : Effect.void)));
    if (isLost) yield* tellLost;
  });

  const use = <A>(act: (storage: StorageService) => Effect.Effect<A, StorageFailure>) => {
    const attempt = Effect.suspend(() =>
      opened ? act(opened.storage) : Effect.fail(new StorageFailure({ reason: "unavailable" })),
    );
    return attempt.pipe(
      Effect.catchIf(
        ({ reason }) => reason === "damaged" && !wasRebuilt,
        () => Effect.andThen(rebuild, attempt),
      ),
      (using) => lock.withPermit(using),
      Effect.uninterruptible,
    );
  };

  yield* open.pipe(
    Effect.catchIf(
      ({ reason }) => reason === "damaged",
      () => rebuild,
    ),
    Effect.uninterruptible,
  );
  return {
    read: (key) => use((storage) => storage.read(key)),
    keys: (area) => use((storage) => storage.keys(area)),
    write: (changes) => use((storage) => storage.write(changes)),
  } satisfies StorageService;
});
