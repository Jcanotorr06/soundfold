import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import type { StoredKind } from "./kept-items.ts";
import { logOperation } from "./observability.ts";
import { isSameAccount, type SourceDetails } from "./source-connection.ts";
import type { SourceFailure } from "./sources.ts";
import type { StorageChange, StorageService } from "./storage.ts";

export type LibraryState = {
  /** Goes up with every change. Ask for the lists again when it does. */
  readonly version: number;
  /**
   * The copy is "opening" while it is read from storage, then "loading" until everything has arrived
   * once. What is there can be used all along. Later changes arrive while it is "whole".
   */
  readonly status: "opening" | "loading" | "whole";
  /** How much has arrived while it is loading, from 0 to 1. */
  readonly share: number;
};

/** The last time that what the server no longer listed was taken out. */
const Compared = Schema.Struct({
  /** When that reading began, by the device's clock. */
  at: Schema.Finite,
  /** What the server listed but couldn't be read. */
  unreadable: Schema.Array(Schema.String),
  /** Whether one of the server's libraries was suddenly empty, so that what this copy had of it stayed. */
  hasEmptied: Schema.Boolean,
});

/** Whether the server has said that it no longer has something, which was put on the device then. */
export type IsGone = (id: string, since: number) => boolean;

const Head = Schema.fromJsonString(
  Schema.Struct({
    address: Schema.String,
    username: Schema.String,
    /** Missing until the copy holds everything. */
    scannedAt: Schema.optionalKey(Schema.Finite),
    /** When this copy was begun, by the device's clock. One that was damaged is begun again. */
    beganAt: Schema.optionalKey(Schema.Finite),
    compared: Schema.optionalKey(Compared),
  }),
);
const Counts = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/**
 * Reads the little that Home shows first on a new device, and gives whether any of it arrived. The library
 * itself has it too, so it doesn't wait long for this, and goes on without it.
 */
export const readForHome = <Part>(
  name: "music" | "books" | "shows",
  parts: Stream.Stream<Part, SourceFailure>,
  put: (part: Part) => void,
) =>
  Effect.gen(function* () {
    let arrived = false;
    const reading = Stream.runForEach(parts, (part) =>
      Effect.sync(() => {
        arrived = true;
        put(part);
      }),
    );
    yield* logOperation(`command.library.read-${name}-for-home`, reading).pipe(
      Effect.timeoutOption("10 seconds"),
      Effect.ignore,
    );
    return arrived;
  });

/**
 * Saves and loads one library's kinds of items, for one account at a time. `Kinds` are in the order in
 * which they are loaded.
 */
export const makeLibraryCopy = Effect.fnUntraced(function* (
  name: "music" | "books" | "shows",
  storage: StorageService,
  kinds: Readonly<Record<string, StoredKind>>,
) {
  const record = { area: "library", key: name } as const;
  const saving = yield* Semaphore.make(1);
  /** Whose library it is. */
  let account: SourceDetails | undefined;
  let scannedAt: number | undefined;
  let beganAt: number | undefined;
  let compared: typeof Compared.Type | undefined;
  /** What another account left in storage. */
  let leftovers: ReadonlyArray<StorageChange> = [];

  return {
    /** As of when the copy holds everything, if it does: a scan of the server's, or its reading. */
    scannedAt: () => scannedAt,
    complete(at: number | undefined) {
      scannedAt = at;
    },
    /** Call this once what the server no longer lists was taken out. */
    compare(at: number, unreadable: Iterable<string | undefined>, hasEmptied: boolean) {
      compared = {
        at,
        unreadable: Array.from(unreadable).filter((id) => id !== undefined),
        hasEmptied,
      };
    },

    /**
     * Tells what is gone from this account's server among what this copy lacks. Gives nothing until the
     * copy was compared with a whole list.
     *
     * What was put on the device after the copy was begun was in it, or was looked for since. A copy that
     * was begun later, because the one before was damaged, may never have had it. Then it can also be in
     * a library whose disk may be missing: one that is empty, or of which only a part was still here.
     */
    isGoneFrom(owner: SourceDetails, hasEmptyLibrary: () => boolean): IsGone | undefined {
      if (!account || !isSameAccount(account, owner) || scannedAt === undefined || !compared)
        return undefined;
      const { at, unreadable, hasEmptied } = compared;
      const unread = new Set(unreadable);
      const began = beganAt ?? Number.POSITIVE_INFINITY;
      let isAnyEmpty: boolean | undefined;
      return (id, since) =>
        since < at &&
        !unread.has(id) &&
        (since > began || !(isAnyEmpty ??= hasEmptied || hasEmptyLibrary()));
    },

    /** Without storage, the copy lasts until the app closes. */
    save: saving.withPermit(
      Effect.suspend(() => {
        if (!account) return Effect.void;
        const taken = Object.values(kinds).map((kind) => kind.takeUnsaved());
        const head = {
          ...account,
          ...Object.fromEntries(
            Object.entries(kinds).map(([kind, items]) => [kind, items.recordCount()]),
          ),
          ...(scannedAt === undefined ? {} : { scannedAt }),
          ...(beganAt === undefined ? {} : { beganAt }),
          ...(compared && { compared }),
        };
        return storage
          .write([
            ...leftovers,
            ...taken.flatMap(({ changes }) => changes),
            { ...record, value: JSON.stringify(head) },
          ])
          .pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (Exit.isSuccess(exit)) leftovers = [];
                else for (const { putBack } of taken) putBack();
              }),
            ),
          );
      }),
    ),

    /** Lets go of all of it, because the account was removed from this device. */
    forget() {
      for (const items of Object.values(kinds)) items.clear();
      account = undefined;
      scannedAt = undefined;
      beganAt = undefined;
      compared = undefined;
      leftovers = [];
    },

    /** Loads what is stored for this account, and says so after each kind. */
    open: Effect.fnUntraced(function* (owner: SourceDetails, loaded: () => void) {
      for (const items of Object.values(kinds)) items.clear();
      account = owner;
      scannedAt = undefined;
      beganAt = yield* Clock.currentTimeMillis;
      compared = undefined;
      leftovers = [];
      loaded();

      const saved = Option.getOrUndefined(yield* Effect.option(storage.read(record)));
      const head = Option.getOrUndefined(Schema.decodeUnknownOption(Head)(saved));
      const counts = Option.getOrUndefined(Schema.decodeUnknownOption(Counts)(saved));
      if (!head || !counts) return;
      const countOf = (kind: string) => {
        const count = counts[kind];
        return typeof count === "number" && Number.isInteger(count) ? count : 0;
      };
      if (!isSameAccount(head, owner)) {
        leftovers = Object.entries(kinds).flatMap(([kind, items]) => items.remove(countOf(kind)));
        return;
      }
      let inOrder = true;
      for (const [kind, items] of Object.entries(kinds)) {
        if (!(yield* items.load(storage, countOf(kind)))) inOrder = false;
        loaded();
      }
      // A damaged copy is read from the server again.
      if (!inOrder) return;
      scannedAt = head.scannedAt;
      // One from before this was kept is older than every Download.
      beganAt = head.beganAt ?? 0;
      compared = head.compared;
    }),
  };
});
