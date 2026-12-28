import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { createStore } from "zustand/vanilla";
import type { makeKeptItems, StoredKind } from "./kept-items.ts";
import { type LibraryState, makeLibraryCopy } from "./library-copy.ts";
import { logOperation } from "./observability.ts";
import { lessAndLessOften } from "./retrying.ts";
import type { SourceDetails } from "./source-connection.ts";
import type { SourceFailure } from "./sources.ts";
import type { StorageService } from "./storage.ts";

/** The list of a library is read again at most this often. */
const HOUR = 3_600_000;

interface Part {
  readonly unchanged: ReadonlyArray<string>;
  readonly unreadable: ReadonlyArray<string | undefined>;
  readonly share: number;
}
/** What is needed of a kind that the server lists, whatever its items are. */
type ListedKind = Pick<ReturnType<typeof makeKeptItems>, "keepOnly">;
/** Keeps what arrived of one kind. */
export type Put = <Item extends { readonly id: string }>(
  kind: ListedKind & { readonly put: (item: Item) => boolean },
  items: ReadonlyArray<Item>,
) => void;

/**
 * The device's own copy of a library of Books or of Shows. It is held in memory, and storage only saves
 * and loads it. Once an hour at most, it is compared with the server's list.
 */
export const makeCheckedLibrary = Effect.fnUntraced(function* <Arriving extends Part>({
  name,
  storage,
  kinds,
  listed,
  read,
  put,
  forget,
}: {
  readonly name: "books" | "shows";
  readonly storage: StorageService;
  /** In the order in which they are loaded. */
  readonly kinds: Readonly<Record<string, StoredKind>>;
  /** Those of them that the server lists. The first is what the library is a library of. */
  readonly listed: readonly [ListedKind, ...ReadonlyArray<ListedKind>];
  readonly read: () => Stream.Stream<Arriving, SourceFailure>;
  readonly put: (part: Arriving, put: Put) => void;
  /** Hears of every change. */
  readonly forget: () => void;
}) {
  const store = createStore<LibraryState>(() => ({ version: 0, status: "opening", share: 0 }));
  const copy = yield* makeLibraryCopy(name, storage, kinds);

  function publish(changed: boolean, state: Partial<LibraryState> = {}) {
    if (changed) forget();
    store.setState(({ version }) => ({ ...state, version: version + 1 }));
  }
  const status = () => (copy.scannedAt() === undefined ? "loading" : "whole");

  const check = Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;
    const age = startedAt - (copy.scannedAt() ?? Number.NEGATIVE_INFINITY);
    // A clock that was turned back says nothing.
    if (age >= 0 && age < HOUR) return;

    const seen = new Map(listed.map((kind) => [kind, new Set<string>()]));
    const unreadable = new Set<string | undefined>();
    let saves = true;
    const merge = Effect.fnUntraced(function* (part: Arriving) {
      let changed = false;
      put(part, (kind, items) => {
        for (const item of items) {
          seen.get(kind)?.add(item.id);
          if (kind.put(item)) changed = true;
        }
      });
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
      for (const [kind, ids] of seen)
        if (kind.keepOnly((id) => ids.has(id) || unreadable.has(id))) gone = true;
    }
    copy.complete(startedAt);
    yield* Effect.ignore(copy.save);
    publish(gone, { status: "whole" });
  });

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    save: copy.save,
    /** Says that something in it changed. */
    changed: () => publish(true),
    /** Loads what is stored for this account. */
    open: Effect.fnUntraced(function* (owner: SourceDetails, loaded: () => void = () => {}) {
      yield* copy.open(owner, () => {
        publish(true, { status: "opening", share: 0 });
        loaded();
      });
      publish(false, { status: status() });
    }),
    /** Goes on trying until the copy is as the server has it. */
    check: logOperation(`command.library.check-${name}`, check).pipe(
      Effect.retry({
        schedule: lessAndLessOften,
        // A rejected sign-in stays rejected. #111 offers the listener to sign in again.
        while: ({ reason }) => reason !== "sign-in-required",
      }),
      Effect.ignore,
    ),
  };
});
