import {
  isOnlyHere,
  noStorage,
  StorageFailure,
  type StorageKey,
  type StorageService,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import { openKeptMark } from "./kept-mark.ts";

const RECORDS = "records";
const OWNER = "owner";
const OWNER_KEY = "tab";

const failure = (error: unknown) =>
  new StorageFailure({
    reason:
      error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "unavailable",
  });

const openDatabase = (name: string) =>
  Effect.callback<{ database: IDBDatabase; isNew: boolean }, StorageFailure>((resume) => {
    let waiting = true;
    let isNew = false;
    // A browser that refuses storage may throw here instead of reporting an error.
    try {
      const request = indexedDB.open(name, 1);
      request.addEventListener("upgradeneeded", () => {
        isNew = true;
        request.result.createObjectStore(RECORDS);
        request.result.createObjectStore(OWNER);
      });
      request.addEventListener("success", () => {
        if (waiting) resume(Effect.succeed({ database: request.result, isNew }));
        else request.result.close();
      });
      request.addEventListener("error", () => resume(Effect.fail(failure(request.error))));
    } catch (error) {
      resume(Effect.fail(failure(error)));
    }
    return Effect.sync(() => {
      waiting = false;
    });
  }).pipe(
    // The app must open even if the browser never answers.
    Effect.timeoutOrElse({
      duration: 3000,
      orElse: () => Effect.fail(new StorageFailure({ reason: "unavailable" })),
    }),
  );

/** Succeeds once everything that `act` does is saved. If any of it fails, none of it is. */
const transact = <A>(
  database: IDBDatabase,
  mode: IDBTransactionMode,
  act: (transaction: IDBTransaction) => () => A,
) =>
  Effect.callback<A, StorageFailure>((resume) => {
    try {
      const transaction = database.transaction([RECORDS, OWNER], mode);
      const result = act(transaction);
      transaction.addEventListener("complete", () => resume(Effect.sync(result)));
      transaction.addEventListener("abort", () => resume(Effect.fail(failure(transaction.error))));
    } catch (error) {
      // Anything else is a bug.
      resume(error instanceof DOMException ? Effect.fail(failure(error)) : Effect.die(error));
    }
  });

const idOf = ({ area, key }: StorageKey) => [area, key];

/** Gives the open database, until the scope closes. */
const makeConnection = Effect.fnUntraced(function* (
  name: string,
  /** Runs when there was no database, and one was made. */
  onNew: Effect.Effect<void> = Effect.void,
) {
  const connecting = yield* Semaphore.make(1);
  let connection: IDBDatabase | undefined;
  let closed = false;

  const connect = Effect.gen(function* () {
    if (closed) return yield* new StorageFailure({ reason: "unavailable" });
    if (connection) return connection;
    const { database: opened, isNew } = yield* openDatabase(name);
    // The scope may have closed in the meantime.
    if (closed) {
      opened.close();
      return yield* new StorageFailure({ reason: "unavailable" });
    }
    const forget = () => {
      if (connection === opened) connection = undefined;
    };
    // The browser closes it when the listener clears the site's data. The next use opens it again.
    opened.addEventListener("close", forget);
    opened.addEventListener("versionchange", () => {
      opened.close();
      forget();
    });
    connection = opened;
    if (isNew) yield* onNew;
    return opened;
  }).pipe((opening) => connecting.withPermit(opening));

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
      connection?.close();
    }),
  );
  return { connect };
});

const readFrom =
  (connect: Effect.Effect<IDBDatabase, StorageFailure>): StorageService["read"] =>
  (key) =>
    Effect.flatMap(connect, (database) =>
      transact(database, "readonly", (transaction) => {
        const request: IDBRequest<unknown> = transaction.objectStore(RECORDS).get(idOf(key));
        return () => (typeof request.result === "string" ? request.result : undefined);
      }),
    );

const keysFrom =
  (connect: Effect.Effect<IDBDatabase, StorageFailure>): StorageService["keys"] =>
  (area) =>
    Effect.flatMap(connect, (database) =>
      transact(database, "readonly", (transaction) => {
        // A list sorts after every text, so this ends after the last key of the area.
        const range = IDBKeyRange.bound([area], [area, []]);
        const request = transaction.objectStore(RECORDS).getAllKeys(range);
        return () =>
          request.result.flatMap((id) =>
            Array.isArray(id) && typeof id[1] === "string" ? [id[1]] : [],
          );
      }),
    );

/** Reads what another tab keeps, until the scope closes. It can't write. */
export const readBrowserStorage = Effect.fnUntraced(function* (name: string) {
  const { connect } = yield* makeConnection(name);
  return {
    read: readFrom(connect),
    keys: keysFrom(connect),
    write: noStorage.write,
  } satisfies StorageService;
});

/**
 * Keeps records in the browser, until the scope closes or the same data is opened again. From then on
 * it can't write any more, even if its tab hasn't noticed yet: each write checks whose turn it is.
 */
export const openBrowserStorage = Effect.fnUntraced(function* (
  name: string,
  /** Runs if the browser has lost Places or unsent edits, which no server has. */
  tellLost: Effect.Effect<void> = Effect.void,
) {
  const me = crypto.randomUUID();
  const mark = openKeptMark(name);
  // A browser drops a database that is damaged, and says nothing. That can also happen while it is in use.
  const { connect } = yield* makeConnection(
    name,
    Effect.suspend(() => (mark.take() ? tellLost : Effect.void)),
  );
  yield* transact(yield* connect, "readwrite", (transaction) => {
    transaction.objectStore(OWNER).put(me, OWNER_KEY);
    return () => {};
  });
  const keys = keysFrom(connect);
  /** Nothing can be lost any more, as after the last Source was disconnected. */
  const unmarkIfEmpty = Effect.gen(function* () {
    const kept = yield* Effect.all([keys("places"), keys("pending-edits")]);
    if (kept.every((one) => one.length === 0)) mark.take();
  });

  return {
    read: readFrom(connect),
    keys,
    write: (changes) => {
      const onlyHere = changes.filter(({ area }) => isOnlyHere(area));
      const write = Effect.flatMap(connect, (database) => {
        // Only now, so that it can't be taken for the mark of an earlier database.
        if (onlyHere.some(({ value }) => value !== undefined)) mark.set();
        return transact(database, "readwrite", (transaction) => {
          const owners = transaction.objectStore(OWNER);
          const records = transaction.objectStore(RECORDS);
          const owner: IDBRequest<unknown> = owners.get(OWNER_KEY);
          owner.addEventListener("success", () => {
            // Nobody owns it after the listener has cleared the site's data.
            if (owner.result === undefined) owners.put(me, OWNER_KEY);
            else if (owner.result !== me) {
              transaction.abort();
              return;
            }
            for (const change of changes) {
              if (change.value === undefined) records.delete(idOf(change));
              else records.put(change.value, idOf(change));
            }
          });
          return () => {};
        });
      });
      return onlyHere.some(({ value }) => value === undefined)
        ? Effect.tap(write, () => Effect.ignore(unmarkIfEmpty))
        : write;
    },
  } satisfies StorageService;
});
