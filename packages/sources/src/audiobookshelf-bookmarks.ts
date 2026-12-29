import type { BooksAndShowsSourceService } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { type Ask, decode, list } from "./audiobookshelf-lists.ts";
import { reader } from "./read-items.ts";

const BookId = Schema.Struct({ libraryItemId: Schema.NonEmptyString });
const Bookmark = Schema.Struct({
  ...BookId.fields,
  time: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  title: Schema.String,
});
const Bookmarks = Schema.Struct({ bookmarks: list });
const identify = Schema.decodeUnknownOption(BookId);
const read = reader(
  "bookmark",
  Bookmark,
  ({ libraryItemId, time, title }) => ({ bookId: libraryItemId, positionSeconds: time, title }),
  (raw) => Option.getOrUndefined(identify(raw))?.libraryItemId,
);

export const readAllBookmarks = (ask: Ask): BooksAndShowsSourceService["readAllBookmarks"] =>
  ask("api.me.bookmarks", "/api/me/bookmarks").pipe(
    Effect.flatMap(decode(Bookmarks)),
    Effect.flatMap(({ bookmarks }) => read(bookmarks)),
  );

export const readBookmarks =
  (ask: Ask): BooksAndShowsSourceService["readBookmarks"] =>
  (bookId) =>
    readAllBookmarks(ask).pipe(
      Effect.map(({ items }) =>
        items.flatMap((item) =>
          item.bookId === bookId
            ? [{ positionSeconds: item.positionSeconds, title: item.title }]
            : [],
        ),
      ),
    );

const pathFor = (bookId: string) => `/api/me/item/${encodeURIComponent(bookId)}/bookmark`;

// POST also updates the title at an existing position.
export const saveBookmark =
  (ask: Ask): BooksAndShowsSourceService["saveBookmark"] =>
  (bookId, { positionSeconds, title }) =>
    ask("api.me.bookmark.save", pathFor(bookId), { time: positionSeconds, title }).pipe(
      Effect.flatMap(decode(Bookmark)),
      Effect.asVoid,
    );

export const removeBookmark =
  (ask: Ask): BooksAndShowsSourceService["removeBookmark"] =>
  (bookId, positionSeconds) =>
    ask(
      "api.me.bookmark.remove",
      `${pathFor(bookId)}/${positionSeconds}`,
      undefined,
      "DELETE",
    ).pipe(Effect.flatMap(decode(Schema.Undefined)));
