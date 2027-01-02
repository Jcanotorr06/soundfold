import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { createStore } from "zustand/vanilla";
import { findEmptied, type makeKeptItems, type StoredKind } from "./kept-items.ts";
import { type LibraryState, makeLibraryCopy, readForHome } from "./library-copy.ts";
import { logOperation } from "./observability.ts";
import { makeLibraryChecks } from "./retrying.ts";
import {
  isSameAccount,
  type ReportLibraryProblem,
  type SourceDetails,
} from "./source-connection.ts";
import type { LibraryName, LibraryPart, SourceFailure } from "./sources.ts";
import type { StorageService } from "./storage.ts";

/** The list of a library is read again at most this often. */
const HOUR = 3_600_000;

/** What is needed of a kind that the server lists, whatever its items are. */
type ListedKind = Pick<
  ReturnType<typeof makeKeptItems<Pick<LibraryName, "id" | "libraryId">>>,
  "all" | "keepOnly" | "size"
>;
/** Keeps what arrived of one kind. */
export type Put = <Item extends { readonly id: string }>(
  kind: ListedKind & { readonly put: (item: Item) => boolean },
  items: ReadonlyArray<Item>,
) => void;

/**
 * The device's own copy of a library of Books or of Shows. It is held in memory, and storage only saves
 * and loads it. Once an hour at most, it is compared with the server's list, unless something says that
 * there is a reason to.
 */
export const makeCheckedLibrary = Effect.fnUntraced(function* <Arriving extends LibraryPart>({
  name,
  storage,
  kinds,
  listed,
  readFirst,
  read,
  put,
  forget,
  reportProblem,
}: {
  readonly name: "books" | "shows";
  readonly storage: StorageService;
  /** In the order in which they are loaded. */
  readonly kinds: Readonly<Record<string, StoredKind>>;
  /** Those of them that the server lists. The first is what the library is a library of. */
  readonly listed: readonly [ListedKind, ...ReadonlyArray<ListedKind>];
  /** What a device gets before the rest, while it doesn't have everything yet. */
  readonly readFirst?: (() => Stream.Stream<Arriving, SourceFailure>) | undefined;
  readonly read: () => Stream.Stream<Arriving, SourceFailure>;
  readonly put: (part: Arriving, put: Put) => void;
  /** Hears of every change. */
  readonly forget: () => void;
  readonly reportProblem?: ReportLibraryProblem | undefined;
}) {
  const store = createStore<LibraryState>(() => ({ version: 0, status: "opening", share: 0 }));
  const copy = yield* makeLibraryCopy(name, storage, kinds);

  function publish(changed: boolean, state: Partial<LibraryState> = {}) {
    if (changed) forget();
    store.setState(({ version }) => ({ ...state, version: version + 1 }));
  }
  const status = () => (copy.scannedAt() === undefined ? "loading" : "whole");

  /** Keeps what arrived, and gives whether that changed anything. */
  function keep(part: Arriving, note: (kind: ListedKind, id: string) => void = () => {}) {
    let changed = false;
    put(part, (kind, items) => {
      for (const item of items) {
        note(kind, item.id);
        if (kind.put(item)) changed = true;
      }
    });
    return changed;
  }

  /** Whether what Home needs has come for this account, so that trying again doesn't ask for it again. */
  let hasFirst = false;

  /** What the last reading listed but couldn't read. */
  let unreadable = new Set<string | undefined>();
  /** Those of the server's libraries that it said were empty, although something was in them. */
  let emptied: ReadonlySet<string> = new Set();
  /** Whose copy this is. Missing while another account's is being opened. */
  let openedFor: SourceDetails | undefined;

  const check = Effect.fnUntraced(function* (isAsked: boolean) {
    if (readFirst && !hasFirst && copy.scannedAt() === undefined)
      hasFirst = yield* readForHome(name, readFirst(), (part) => publish(keep(part)));
    const startedAt = yield* Clock.currentTimeMillis;
    const age = startedAt - (copy.scannedAt() ?? Number.NEGATIVE_INFINITY);
    // A clock that was turned back says nothing.
    if (!isAsked && age >= 0 && age < HOUR) return;

    const seen = new Map(listed.map((kind) => [kind, new Set<string>()]));
    const libraryIds = new Set<string>();
    unreadable = new Set();
    let saves = true;
    const merge = Effect.fnUntraced(function* (part: Arriving) {
      const changed = keep(part, (kind, id) => seen.get(kind)?.add(id));
      for (const { id } of part.libraries ?? []) libraryIds.add(id);
      for (const id of part.unchanged) seen.get(listed[0])?.add(id);
      for (const id of part.unreadable) unreadable.add(id);
      publish(changed, { status: status(), share: part.share });
      // When storage is full, trying again with ever more would only slow down the rest.
      if (saves && changed) saves = Option.isSome(yield* Effect.option(copy.save));
    });
    yield* Stream.runForEach(read(), merge);

    // An unreadable item keeps its last good copy. One without an ID could be any of them. And a
    // library that is suddenly empty is more likely a disk that isn't there.
    let gone = false;
    if (seen.get(listed[0])?.size !== 0 && !unreadable.has(undefined)) {
      const mainIds = seen.get(listed[0]);
      const found = findEmptied(
        listed[0].all(),
        libraryIds,
        (id) => mainIds?.has(id) === true || unreadable.has(id),
      );
      emptied = found.emptied;
      copy.compare(startedAt, unreadable, emptied.size > 0);
      for (const [kind, ids] of seen) {
        const removed = kind.keepOnly(
          (id, item) => ids.has(id) || unreadable.has(id) || found.stays(item),
        );
        if (removed.length > 0) gone = true;
      }
    }
    copy.complete(startedAt);
    yield* Effect.ignore(copy.save);
    publish(gone, { status: "whole" });
  });

  const isOpenFor = (owner: SourceDetails) =>
    openedFor !== undefined && isSameAccount(openedFor, owner);

  const checks = yield* makeLibraryChecks;
  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    save: copy.save,
    /**
     * Whether this account's server doesn't have what this copy lacks. That isn't known before everything
     * was read, nor of what couldn't be read, nor from an empty list.
     */
    isMissing: (id: string, owner: SourceDetails) =>
      isOpenFor(owner) &&
      store.getState().status === "whole" &&
      emptied.size === 0 &&
      listed[0].size() > 0 &&
      !unreadable.has(undefined) &&
      !unreadable.has(id),
    /**
     * The same for what was put on the device then. This also holds after a restart, and only says what
     * the server itself has confirmed. Gives nothing while that isn't known.
     */
    isGoneFrom: (owner: SourceDetails, hasEmptyLibrary: () => boolean) =>
      copy.isGoneFrom(owner, hasEmptyLibrary),
    /** Whether all that is stored for this account was loaded. */
    isOpenFor,
    /** Takes in some of it, and saves that. Nothing leaves, because the rest wasn't looked at. */
    readSome: Effect.fnUntraced(function* (
      owner: SourceDetails,
      parts: Stream.Stream<Arriving, SourceFailure>,
    ) {
      yield* Stream.runForEach(parts, (part) =>
        Effect.sync(() => {
          if (isOpenFor(owner) && keep(part)) publish(true);
        }),
      );
      yield* Effect.ignore(copy.save);
    }),
    /** Says that something in it changed. Its lists can have been worked out again already. */
    changed: (forgets = true) => publish(forgets),
    /** Loads what is stored for this account. */
    open: Effect.fnUntraced(function* (owner: SourceDetails, loaded: () => void = () => {}) {
      hasFirst = false;
      unreadable = new Set();
      emptied = new Set();
      openedFor = undefined;
      yield* copy.open(owner, () => {
        publish(true, { status: "opening", share: 0 });
        loaded();
      });
      openedFor = owner;
      publish(false, { status: status() });
    }),
    /** Lets go of it, because the account was removed from this device. */
    leave: () => {
      copy.forget();
      openedFor = undefined;
      publish(true, { status: "opening", share: 0 });
    },
    /** Goes on checking whether the copy is as the server has it. */
    check: (owner: SourceDetails) =>
      checks.run(
        (isAsked) =>
          Effect.annotateLogs(logOperation(`command.library.check-${name}`, check(isAsked)), {
            source: "books-and-shows",
          }),
        ({ reason }) => reason !== "sign-in-required",
        (error) => reportProblem?.(owner, name, error?.reason),
      ),
    retry: checks.wake,
    /** Reads the server's list although the hour isn't over. */
    ask: checks.ask,
    /** Does so too, and waits until that has succeeded or failed. */
    checkAll: checks.checkAll,
    setForeground: checks.setForeground,
  };
});
