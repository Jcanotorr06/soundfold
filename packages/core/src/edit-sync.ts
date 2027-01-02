import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { StoreApi } from "zustand/vanilla";

import { type EditJournal, type JournalSnapshot, openEditJournal } from "./edit-journal.ts";
import { logOperation } from "./observability.ts";
import { lessAndLessOften } from "./retrying.ts";
import {
  accountChangesOf,
  isAccountOf,
  isSameAccount,
  openAccountOf,
  type ReportSourceWork,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import type { SourceFailure } from "./sources.ts";
import { noStorage, Storage, type StorageFailure, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

/** Whether the server answered and said no, so that asking again would change nothing. */
export const isRefusal = ({ reason }: SourceFailure) =>
  reason === "refused" || reason === "missing";

/**
 * Keeps what the listener can edit in step with the server, for the account that is signed in. While that
 * account has to sign in again, edits are still saved. It synchronises when the app opens or is returned to,
 * when something is edited, every few minutes while the app shows, and less and less often while it fails.
 */
export const startEditSync = Effect.fnUntraced(function* <Confirmed, Edit>(
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  deviceStorage: StorageService,
  {
    name,
    saved,
    empty,
    tellDamaged,
    publish,
    signedIn,
    synchronise,
    reportPending,
  }: {
    /** Also where it is stored. */
    readonly name: "favourites" | "playlists" | "bookmarks" | "up-next";
    /** How it is stored. */
    readonly saved: Schema.Codec<JournalSnapshot<Confirmed, Edit>, string>;
    /** Where it starts, also when what was stored can't be read. */
    readonly empty: JournalSnapshot<Confirmed, Edit>;
    readonly tellDamaged: Effect.Effect<void>;
    /** Gets nothing while no account is open. */
    readonly publish: (snapshot: JournalSnapshot<Confirmed, Edit> | undefined) => void;
    /** Hears of each sign-in, also to the same account again. */
    readonly signedIn?: () => void;
    readonly reportPending?: ReportSourceWork | undefined;
    /** Reads what the server has, then sends what is pending. It must stop once the account has changed. */
    readonly synchronise: (
      journal: EditJournal<Confirmed, Edit>,
      isCurrent: () => boolean,
    ) => Effect.Effect<void, SourceFailure | StorageFailure>;
  },
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, deviceStorage),
    Effect.orElseSucceed(() => noStorage),
  );
  const wake = yield* Queue.sliding<void>(1);
  const refresh = Effect.asVoid(Queue.offer(wake, undefined));
  let foreground = true;
  let active:
    | { readonly owner: SourceDetails; readonly journal: EditJournal<Confirmed, Edit> }
    | undefined;

  const keyFor = (owner: SourceDetails) =>
    ({
      area: "pending-edits",
      key: JSON.stringify([name, owner.address, owner.username]),
    }) as const;
  const { source, remembered } = connection.getState();
  if (!source && remembered && reportPending) {
    const stored = yield* Effect.option(storage.read(keyFor(remembered)));
    if (Option.isSome(stored)) {
      const snapshot = Schema.decodeUnknownOption(saved)(stored.value);
      reportPending(remembered, name, Option.getOrElse(snapshot, () => empty).pending.length);
    }
  }

  const open = Effect.fnUntraced(function* (owner: SourceDetails) {
    // One journal at a time may write the record.
    if (active && isSameAccount(active.owner, owner)) return active.journal;
    active = undefined;
    publish(undefined);
    const journal = yield* openEditJournal(
      storage,
      keyFor(owner),
      (stored) => {
        if (stored === undefined) return Effect.succeed(empty);
        const decoded = Schema.decodeOption(saved)(stored);
        return Option.isSome(decoded)
          ? Effect.succeed(decoded.value)
          : Effect.as(tellDamaged, empty);
      },
      (snapshot) => {
        if (!isAccountOf(connection.getState(), owner)) return;
        publish(snapshot);
        reportPending?.(owner, name, snapshot.pending.length);
      },
    );
    active = { owner, journal };
    return journal;
  });

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    const journal = yield* open(owner);
    signedIn?.();
    const isCurrent = () => connection.getState().source === owner;

    let delay = 1000;
    while (isCurrent()) {
      const result = yield* Effect.result(
        logOperation(`command.${name}.sync`, synchronise(journal, isCurrent)),
      );
      const after = Result.isSuccess(result) ? "3 minutes" : delay;
      delay = Result.isSuccess(result) ? 1000 : Math.min(delay * 2, 300_000);
      yield* Effect.raceFirst(
        Queue.take(wake),
        foreground &&
          !(
            Result.isFailure(result) &&
            "reason" in result.failure &&
            result.failure.reason === "sign-in-required"
          )
          ? Effect.sleep(after)
          : Effect.never,
      );
    }
  });

  const openFor = openAccountOf(connection.getState());
  if (!source && openFor) yield* Effect.ignore(open(openFor));

  const leave = Effect.sync(() => {
    active = undefined;
    publish(undefined);
  });
  yield* accountChangesOf(connection).pipe(
    Stream.switchMap((change) => {
      if (!change) return Stream.empty;
      return Stream.fromEffectDrain(
        change === "removed" ? leave : keep(change).pipe(Effect.retry(lessAndLessOften)),
      );
    }),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return {
    /** Saves edits, and sends them as soon as possible. Says whether there were any. */
    enqueue: Effect.fnUntraced(function* (
      makeEdits: (before: JournalSnapshot<Confirmed, Edit>) => ReadonlyArray<Edit>,
    ) {
      if (!active || !isAccountOf(connection.getState(), active.owner)) return false;
      const isChanged = yield* active.journal.enqueue(makeEdits);
      if (isChanged) yield* refresh;
      return isChanged;
    }),
    setForeground: (visible: boolean) =>
      Effect.sync(() => {
        foreground = visible;
      }).pipe(Effect.andThen(refresh)),
    refresh,
  };
});
