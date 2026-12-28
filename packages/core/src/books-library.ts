import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { createStore, type StoreApi } from "zustand/vanilla";
import { type KeptProgress, makeBookViews, progressId } from "./book-views.ts";
import { makeCovers, type OpenCovers } from "./covers.ts";
import { makeKeptItems } from "./kept-items.ts";
import { type LibraryState, makeLibraryCopy } from "./library-copy.ts";
import { logOperation } from "./observability.ts";
import { lessAndLessOften } from "./retrying.ts";
import { accountsOf, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import {
  Book,
  BookCollection,
  type BooksAndShowsSourceService,
  type BooksLibraryPart,
  LibraryName,
} from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

/** The list of Books is read again at most this often. */
const HOUR = 3_600_000;

const KeptProgressSchema = Schema.Struct({
  id: Schema.String,
  positionSeconds: Schema.Finite,
  updatedAt: Schema.Finite,
  finished: Schema.Boolean,
  dismissed: Schema.Boolean,
}) satisfies Schema.Codec<KeptProgress, unknown>;

/**
 * The device's own copy of the Books Library, with how far each one was heard. It is held in memory, and
 * storage only saves and loads it. It starts by itself when the connection is signed in, never waits for
 * music, and works without storage too.
 */
export const startBooksLibrary = Effect.fnUntraced(function* (
  source: Pick<BooksAndShowsSourceService, "readBooks" | "readAllProgress" | "resolveCover">,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  device: { readonly storage: StorageService; readonly openCovers: OpenCovers },
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const store = createStore<LibraryState>(() => ({ version: 0, status: "opening", share: 0 }));

  const names = Schema.fromJsonString(Schema.Array(LibraryName));
  const kinds = {
    // The Books first, because the library opens on them.
    books: makeKeptItems("books/books", Schema.fromJsonString(Schema.Array(Book))),
    progress: makeKeptItems(
      "books/progress",
      Schema.fromJsonString(Schema.Array(KeptProgressSchema)),
    ),
    authors: makeKeptItems("books/authors", names),
    series: makeKeptItems("books/series", names),
    collections: makeKeptItems(
      "books/collections",
      Schema.fromJsonString(Schema.Array(BookCollection)),
    ),
  };
  const copy = yield* makeLibraryCopy("books", storage, kinds);
  const covers = yield* makeCovers(source.resolveCover);
  const { forget, ...views } = makeBookViews(kinds);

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

    const seen = {
      books: new Set<string>(),
      authors: new Set<string>(),
      series: new Set<string>(),
      collections: new Set<string>(),
    };
    const unreadable = new Set<string | undefined>();
    let saves = true;
    const merge = Effect.fnUntraced(function* (part: BooksLibraryPart) {
      let changed = false;
      function put<Item extends { readonly id: string }>(
        kept: { readonly put: (item: Item) => boolean },
        ids: Set<string>,
        items: ReadonlyArray<Item>,
      ) {
        for (const item of items) {
          ids.add(item.id);
          if (kept.put(item)) changed = true;
        }
      }
      put(kinds.books, seen.books, part.books);
      put(kinds.authors, seen.authors, part.authors);
      put(kinds.series, seen.series, part.series);
      put(kinds.collections, seen.collections, part.collections);
      for (const id of part.unchanged) seen.books.add(id);
      for (const id of part.unreadable) unreadable.add(id);
      publish(changed, { status: status(), share: part.share });
      // When storage is full, trying again with ever more would only slow down the rest.
      if (saves && changed) saves = Option.isSome(yield* Effect.option(copy.save));
    });
    yield* Stream.runForEach(source.readBooks(kinds.books.get), merge);

    // An unreadable item keeps its last good copy. One without an ID could be any of them. And a
    // library that is suddenly empty is more likely a disk that isn't there.
    let gone = false;
    if (seen.books.size > 0 && !unreadable.has(undefined)) {
      for (const kind of ["books", "authors", "series", "collections"] as const) {
        const isPresent = (id: string) => seen[kind].has(id) || unreadable.has(id);
        if (kinds[kind].keepOnly(isPresent)) gone = true;
      }
    }
    copy.complete(startedAt);
    yield* Effect.ignore(copy.save);
    publish(gone, { status: "whole" });
  });

  const readProgress = Effect.gen(function* () {
    const { items, unreadable } = yield* source.readAllProgress;
    const seen = new Set(unreadable.map((item) => item && progressId(item)));
    let changed = false;
    for (const { kind, id, positionSeconds, updatedAt, finished, dismissed } of items) {
      const key = progressId({ kind, id });
      seen.add(key);
      const progress = { id: key, positionSeconds, updatedAt, finished, dismissed };
      if (kinds.progress.put(progress)) changed = true;
    }
    if (!seen.has(undefined) && kinds.progress.keepOnly((id) => seen.has(id))) changed = true;
    if (!changed) return;
    publish(true);
    yield* Effect.ignore(copy.save);
  });

  const wake = yield* Queue.sliding<void>(1);
  const refresh = Effect.asVoid(Queue.offer(wake, undefined));

  /** Reads it now and whenever it is asked for, and less and less often while that fails. */
  const followProgress = Effect.gen(function* () {
    let delay = 1000;
    while (true) {
      const result = yield* Effect.result(
        logOperation("command.library.read-progress", readProgress),
      );
      const again =
        Result.isFailure(result) && result.failure.reason !== "sign-in-required"
          ? Effect.sleep(delay)
          : Effect.never;
      delay = Result.isSuccess(result) ? 1000 : Math.min(delay * 2, 300_000);
      yield* Effect.raceFirst(Queue.take(wake), again);
    }
  });

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* covers.open(device.openCovers(owner));
    yield* copy.open(owner, () => publish(true, { status: "opening", share: 0 }));
    publish(false, { status: status() });
    const checking = logOperation("command.library.check-books", check).pipe(
      Effect.retry({
        schedule: lessAndLessOften,
        // A rejected sign-in stays rejected. #111 offers the listener to sign in again.
        while: ({ reason }) => reason !== "sign-in-required",
      }),
      Effect.ignore,
    );
    yield* Effect.all([checking, followProgress], { concurrency: "unbounded", discard: true });
  });

  yield* accountsOf(connection).pipe(
    Stream.switchMap((owner) => (owner ? Stream.fromEffectDrain(keep(owner)) : Stream.empty)),
    Stream.runDrain,
    Effect.forkScoped,
  );

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** Reads progress again. */
    refresh,
    setForeground: (visible: boolean) => (visible ? refresh : Effect.void),
    ...views,
    covers: { shown: covers.shown, load: covers.load },
  };
});

export type RunningBooksLibrary = Effect.Success<ReturnType<typeof startBooksLibrary>>;
