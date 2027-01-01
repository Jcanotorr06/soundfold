import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Semaphore from "effect/Semaphore";

import { lessAndLessOften } from "./retrying.ts";
import type { StorageKey, StorageService } from "./storage.ts";

export type JournalSnapshot<Confirmed, Edit> = {
  readonly confirmed: Confirmed;
  readonly pending: ReadonlyArray<Edit>;
};

/** One atomic record keeps the confirmed state and the edits that still need to be sent together. */
export const openEditJournal = Effect.fnUntraced(function* <Confirmed, Edit>(
  storage: StorageService,
  key: StorageKey,
  decode: (saved: string | undefined) => Effect.Effect<JournalSnapshot<Confirmed, Edit>>,
  publish: (snapshot: JournalSnapshot<Confirmed, Edit>) => void,
) {
  const lock = yield* Semaphore.make(1);
  const saved = yield* Effect.result(storage.read(key));
  let snapshot = yield* decode(Result.isSuccess(saved) ? saved.success : undefined);
  publish(snapshot);

  const change = (
    update: (before: JournalSnapshot<Confirmed, Edit>) => JournalSnapshot<Confirmed, Edit>,
    needsStorage: boolean,
  ) =>
    lock.withPermit(
      Effect.gen(function* () {
        // If reading failed, the account can still see server data. Its saved edits may still
        // exist, so replacing the record would be unsafe.
        if (needsStorage && Result.isFailure(saved)) return yield* saved.failure;
        const after = update(snapshot);
        if (after === snapshot) return false;
        if (Result.isSuccess(saved)) {
          yield* storage.write([{ ...key, value: JSON.stringify(after) }]);
        }
        snapshot = after;
        publish(after);
        return true;
      }).pipe(Effect.uninterruptible),
    );

  return {
    read: () => snapshot,
    /** Saves all of these edits or none. Says whether there were any. */
    enqueue: (makeEdits: (before: JournalSnapshot<Confirmed, Edit>) => ReadonlyArray<Edit>) =>
      change((before) => {
        const edits = makeEdits(before);
        return edits.length === 0 ? before : { ...before, pending: [...before.pending, ...edits] };
      }, true),
    refresh: (update: (confirmed: Confirmed) => Confirmed) =>
      change((before) => {
        const confirmed = update(before.confirmed);
        return confirmed === before.confirmed ? before : { ...before, confirmed };
      }, false),
    updateFirst: (update: (edit: Edit) => Edit) =>
      change((before) => {
        const first = before.pending[0];
        return first === undefined
          ? before
          : { ...before, pending: [update(first), ...before.pending.slice(1)] };
      }, true),
    /** Once the server answers, a failed save retries this commit of the result. */
    finish: (confirmed: Confirmed) =>
      change((before) => ({ confirmed, pending: before.pending.slice(1) }), true).pipe(
        Effect.retry(lessAndLessOften),
      ),
  };
});

export type EditJournal<Confirmed, Edit> = Effect.Success<
  ReturnType<typeof openEditJournal<Confirmed, Edit>>
>;
