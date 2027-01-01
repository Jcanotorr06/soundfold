import { openRecoverableStorage, StorageFailure, type StorageService } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { deleteDatabaseAsync, openDatabaseAsync } from "expo-sqlite";

/**
 * By the number in "Error code 13: database or disk is full", or by SQLite's own words, which is all that
 * `execAsync` gives: https://www.sqlite.org/rescode.html
 */
function failure(error: unknown) {
  const text = String(error);
  // The last 8 bits are the kind of error. Those above say more about it.
  const code = Number(/Error code (\d+)/u.exec(text)?.[1] ?? 0) % 256;
  if (code === 13 || /disk is full/u.test(text)) return new StorageFailure({ reason: "full" });
  // Damaged, or not a database at all.
  if (code === 11 || code === 26 || /malformed|file is not a database/u.test(text))
    return new StorageFailure({ reason: "damaged" });
  return new StorageFailure({ reason: "unavailable" });
}

const attempt = <A>(work: () => Promise<A>) => Effect.tryPromise({ try: work, catch: failure });

/** Whoever reads a record checks it, so one that is damaged is given as it is. */
function textOf(value: string) {
  try {
    return String(JSON.parse(value));
  } catch {
    return value;
  }
}

/**
 * Keeps records in a database file on the device, until the scope closes. Values are kept as JSON,
 * which escapes null characters, because expo-sqlite reads text only up to the first one.
 */
const openFile = Effect.fnUntraced(function* (file: string) {
  const database = yield* Effect.acquireRelease(
    attempt(() => openDatabaseAsync(file)),
    (opened) => Effect.ignore(attempt(() => opened.closeAsync())),
  );
  yield* attempt(() =>
    database.execAsync(
      `CREATE TABLE IF NOT EXISTS records (
        area TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (area, key)
      )`,
    ),
  );
  // There is one connection, so anything else done during a transaction would become part of it.
  const lock = yield* Semaphore.make(1);
  const alone = <A>(work: () => Promise<A>) =>
    Effect.uninterruptible(lock.withPermit(attempt(work)));

  return {
    read: ({ area, key }) =>
      alone(async () => {
        const record = await database.getFirstAsync<{ value: string }>(
          "SELECT value FROM records WHERE area = ? AND key = ?",
          area,
          key,
        );
        return record ? textOf(record.value) : undefined;
      }),
    keys: (area) =>
      alone(async () => {
        const records = await database.getAllAsync<{ key: string }>(
          // oxlint-disable-next-line lingui/no-unlocalized-strings -- This is a query.
          "SELECT key FROM records WHERE area = ?",
          area,
        );
        return records.map(({ key }) => key);
      }),
    write: (changes) =>
      alone(() =>
        database.withTransactionAsync(async () => {
          for (const { area, key, value } of changes) {
            // oxlint-disable-next-line eslint/no-await-in-loop -- A later change to a record must win.
            await (value === undefined
              ? database.runAsync("DELETE FROM records WHERE area = ? AND key = ?", area, key)
              : database.runAsync(
                  "INSERT OR REPLACE INTO records (area, key, value) VALUES (?, ?, ?)",
                  area,
                  key,
                  JSON.stringify(value),
                ));
          }
        }),
      ),
  } satisfies StorageService;
});

/** The same, and begins the file again if it is damaged. `tellLost` runs if that may have lost something. */
export const openDeviceStorage = (file: string, tellLost: Effect.Effect<void>) =>
  openRecoverableStorage(
    { open: openFile(file), remove: attempt(() => deleteDatabaseAsync(file)) },
    tellLost,
  );
