import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { createStore } from "zustand/vanilla";

import { isRefusal, startEditSync } from "./edit-sync.ts";
import { logOperation } from "./observability.ts";
import type { BookBookmark, BooksAndShowsSourceService } from "./sources.ts";
import type { SpokenOnDeviceService } from "./spoken-places.ts";

const Position = Schema.Struct({
  bookId: Schema.NonEmptyString,
  positionSeconds: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
});
const Bookmark = Schema.Struct({ ...Position.fields, title: Schema.String });
const Edit = Schema.Struct({
  ...Position.fields,
  title: Schema.NullOr(Schema.String),
  keepTitle: Schema.optionalKey(Schema.Boolean),
});
const Saved = Schema.fromJsonString(
  Schema.Struct({ confirmed: Schema.Array(Bookmark), pending: Schema.Array(Edit) }),
);
type Snapshot = typeof Saved.Type;
type Edit = typeof Edit.Type;

const keyOf = ({ bookId, positionSeconds }: typeof Position.Type) =>
  JSON.stringify([bookId, positionSeconds]);
const index = (items: ReadonlyArray<BookBookmark>) =>
  new Map(items.map((item) => [keyOf(item), item]));

function apply(items: Map<string, BookBookmark>, edit: Edit) {
  const key = keyOf(edit);
  if (edit.title === null) items.delete(key);
  else if (!edit.keepTitle || !items.has(key))
    items.set(key, {
      bookId: edit.bookId,
      positionSeconds: edit.positionSeconds,
      title: edit.title,
    });
}

function shown({ confirmed, pending }: Snapshot) {
  const visible = index(confirmed);
  for (const edit of pending) apply(visible, edit);
  const byBook = new Map<string, BookBookmark[]>();
  for (const bookmark of visible.values()) {
    const entries = byBook.get(bookmark.bookId) ?? [];
    entries.push(bookmark);
    byBook.set(bookmark.bookId, entries);
  }
  for (const entries of byBook.values())
    entries.sort((first, second) => first.positionSeconds - second.positionSeconds);
  return byBook;
}

const unchanged = (before: Snapshot["confirmed"], remote: Map<string, BookBookmark>) =>
  before.length === remote.size &&
  before.every((item) => remote.get(keyOf(item))?.title === item.title);

export const startBookmarks = Effect.fnUntraced(function* (
  source: Pick<BooksAndShowsSourceService, "readAllBookmarks" | "saveBookmark" | "removeBookmark">,
  { connection, storage, reportPending, notices: { show, clear } }: SpokenOnDeviceService,
) {
  const state = createStore<ReadonlyMap<string, ReadonlyArray<BookBookmark>> | undefined>(
    () => undefined,
  );
  const sync = yield* startEditSync<Snapshot["confirmed"], Edit>(connection, storage, {
    name: "bookmarks",
    reportPending,
    saved: Saved,
    empty: { confirmed: [], pending: [] },
    tellDamaged: show({ type: "bookmarks-damaged" }),
    publish: (snapshot) => state.setState(snapshot && shown(snapshot), true),
    synchronise: Effect.fnUntraced(function* (journal, isCurrent) {
      while (isCurrent()) {
        const edit = journal.read().pending[0];
        // A new read before each edit accounts for changes elsewhere and for a lost write reply.
        const { items, unreadable } = yield* source.readAllBookmarks;
        if (!isCurrent()) return;
        const partial = new Set(unreadable);
        const remote = index(items);
        const confirmed = index(
          journal
            .read()
            .confirmed.filter(({ bookId }) => partial.has(undefined) || partial.has(bookId)),
        );
        for (const [key, bookmark] of remote) confirmed.set(key, bookmark);
        const refresh = journal.refresh((before) =>
          unchanged(before, confirmed) ? before : Array.from(confirmed.values()),
        );
        if (!edit) {
          yield* refresh;
          return;
        }
        const { bookId, positionSeconds, title, keepTitle } = edit;
        const key = keyOf(edit);
        const already = remote.get(key)?.title;
        const readable = !partial.has(undefined) && !partial.has(bookId);
        const write =
          title === null
            ? already === undefined && readable
              ? Effect.void
              : source.removeBookmark(bookId, positionSeconds)
            : already === title || (keepTitle && already !== undefined)
              ? Effect.void
              : source.saveBookmark(bookId, { positionSeconds, title });
        const result = yield* Effect.result(write);
        const removed =
          title === null && Result.isFailure(result) && result.failure.reason === "missing";
        if (Result.isFailure(result) && !isRefusal(result.failure)) {
          yield* refresh;
          return yield* result.failure;
        }
        if (Result.isSuccess(result) || removed) {
          apply(confirmed, edit);
        }
        yield* journal.finish(Array.from(confirmed.values()));
        if (isCurrent() && Result.isFailure(result) && !removed)
          yield* show({ type: "bookmark-refused" });
        if (!journal.read().pending.length) return;
      }
    }),
  });

  const edit = (change: Edit) =>
    logOperation(
      "command.bookmarks.edit",
      sync
        .enqueue(() => [change])
        .pipe(
          Effect.orElseSucceed(() => false),
          Effect.tap((saved) =>
            saved ? clear("bookmark-unsaved") : show({ type: "bookmark-unsaved" }),
          ),
        ),
    );

  return {
    state: { getState: state.getState, subscribe: state.subscribe },
    save: ({ bookId, positionSeconds, title }: BookBookmark, keepTitle = false) =>
      title.trim() && Number.isFinite(positionSeconds) && positionSeconds >= 0
        ? edit({ bookId, positionSeconds, title: title.trim(), ...(keepTitle && { keepTitle }) })
        : Effect.succeed(false),
    remove: (bookId: string, positionSeconds: number) =>
      Number.isFinite(positionSeconds) && positionSeconds >= 0
        ? edit({ bookId, positionSeconds, title: null })
        : Effect.succeed(false),
    setForeground: sync.setForeground,
    refresh: sync.refresh,
  };
});
