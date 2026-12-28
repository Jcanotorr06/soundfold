import {
  type Book,
  type BookCollection,
  type BooksAndShowsSourceService,
  type BooksLibraryPart,
  type LibraryName,
  SourceFailure,
  type SourceEffect,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

/** Sends a request for the account that is signed in. With a body, it is a POST. */
export type Ask = (name: string, path: string, body?: object) => SourceEffect<unknown>;

const text = Schema.optionalKey(Schema.NullOr(Schema.String));
const list = Schema.Array(Schema.Unknown);

const Libraries = Schema.Struct({
  libraries: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      mediaType: Schema.String,
      lastScan: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    }),
  ),
});
const Page = Schema.Struct({ results: list, total: Schema.Int });
const Authors = Schema.Struct({ authors: list });
const Details = Schema.Struct({ libraryItems: list });
const Me = Schema.Struct({ mediaProgress: list });

/** A Book as the server lists it, which is only enough to tell whether it changed. */
const ListedBook = Schema.Struct({
  id: Schema.NonEmptyString,
  updatedAt: Schema.Finite,
  media: Schema.Struct({
    numTracks: Schema.Int,
    metadata: Schema.Struct({ authorName: text, seriesName: text }),
  }),
});
const RawBook = Schema.Struct({
  id: Schema.NonEmptyString,
  libraryId: Schema.NonEmptyString,
  addedAt: Schema.Finite,
  updatedAt: Schema.Finite,
  media: Schema.Struct({
    coverPath: text,
    duration: Schema.Finite,
    metadata: Schema.Struct({
      title: Schema.NonEmptyString,
      titleIgnorePrefix: text,
      publishedYear: text,
      authors: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString })),
      narrators: Schema.Array(Schema.String),
      series: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString, sequence: text })),
    }),
    chapters: Schema.Array(Schema.Struct({ start: Schema.Finite, title: Schema.String })),
    tracks: Schema.Array(Schema.Struct({ duration: Schema.Finite })),
  }),
});
const RawAuthor = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  imagePath: text,
  updatedAt: Schema.Finite,
});
const RawSeries = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  nameIgnorePrefix: text,
});
const RawCollection = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  books: Schema.Array(Schema.Struct({ id: Schema.NonEmptyString })),
});
const RawProgress = Schema.Struct({
  // Missing for something that the server no longer has.
  libraryItemId: text,
  episodeId: text,
  currentTime: Schema.Finite,
  isFinished: Schema.Boolean,
  hideFromContinueListening: Schema.Boolean,
  lastUpdate: Schema.Finite,
});

/** The longest side in pixels. It is sharp on a Book's page, and one size means one copy to keep. */
const COVER_SIZE = 600;

// An item's last change is part of its cover's ID, because the server has no ID for the picture.
const coverIdOf = (kind: "items" | "authors", id: string, updatedAt: number) =>
  `${kind}/${id}/${updatedAt}`;

/** Where the picture with this ID is. */
export function coverPath(coverId: string) {
  const [, kind, id, changed] = /^(items|authors)\/([\w-]+)\/(\d+)$/u.exec(coverId) ?? [];
  if (kind === undefined || id === undefined || changed === undefined) return undefined;
  const picture = kind === "items" ? "cover" : "image";
  // Only the width can be given without also making a wide cover higher.
  return `/api/${kind}/${id}/${picture}?width=${COVER_SIZE}&ts=${changed}`;
}

const toBook = ({ id, libraryId, addedAt, updatedAt, media }: typeof RawBook.Type): Book => {
  const { title, titleIgnorePrefix, publishedYear, authors, narrators, series } = media.metadata;
  const [first, second, ...others] = media.tracks.map(({ duration }) => duration);
  return {
    id,
    title,
    ...(titleIgnorePrefix ? { sortTitle: titleIgnorePrefix } : {}),
    ...(media.coverPath ? { coverId: coverIdOf("items", id, updatedAt) } : {}),
    libraryId,
    addedAt,
    authors: authors.map(({ name }) => name),
    narrators: narrators.filter(Boolean),
    series: series.map(({ name, sequence }) =>
      sequence ? { title: name, sequence } : { title: name },
    ),
    ...(publishedYear ? { year: publishedYear } : {}),
    durationSeconds: media.duration,
    chapters: media.chapters.map((chapter) => ({
      title: chapter.title,
      startSeconds: chapter.start,
    })),
    ...(first === undefined || second === undefined ? {} : { parts: [first, second, ...others] }),
    updatedAt,
  };
};

const toAuthor = ({ id, name, imagePath, updatedAt }: typeof RawAuthor.Type): LibraryName => ({
  id,
  title: name,
  ...(imagePath ? { coverId: coverIdOf("authors", id, updatedAt) } : {}),
});
const toSeries = ({ id, name, nameIgnorePrefix }: typeof RawSeries.Type): LibraryName => ({
  id,
  title: name,
  ...(nameIgnorePrefix ? { sortTitle: nameIgnorePrefix } : {}),
});
const toCollection = ({ id, name, books }: typeof RawCollection.Type): BookCollection => ({
  id,
  title: name,
  bookIds: books.map((book) => book.id),
});

/**
 * Whether the device has the Book as it is listed. Renaming an author or a series doesn't count as a
 * change of the Book, so their names are compared too.
 */
function isUnchanged(book: Book | undefined, { updatedAt, media }: typeof ListedBook.Type) {
  if (book?.updatedAt !== updatedAt) return false;
  const { authorName, seriesName } = media.metadata;
  const series = book.series.map(({ title, sequence }) =>
    sequence === undefined ? title : `${title} #${sequence}`,
  );
  return book.authors.join(", ") === authorName && series.join(", ") === seriesName;
}

const invalidReply = () => new SourceFailure({ reason: "invalid-reply" });
const decode =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (reply: unknown) =>
    Schema.decodeUnknownEffect(schema)(reply).pipe(Effect.mapError(invalidReply));

const idOf = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.NonEmptyString }));

/** Reads each item on its own, so that a malformed one can't break the rest. */
const reader =
  <Raw, Item>(kind: string, schema: Schema.Codec<Raw, unknown>, convert: (raw: Raw) => Item) =>
  (raws: ReadonlyArray<unknown>) =>
    Effect.gen(function* () {
      const items: Array<Item> = [];
      const unreadable: Array<string | undefined> = [];
      for (const raw of raws) {
        const decoded = Schema.decodeUnknownOption(schema)(raw);
        if (Option.isSome(decoded)) {
          items.push(convert(decoded.value));
          continue;
        }
        const id = Option.getOrUndefined(idOf(raw))?.id;
        unreadable.push(id);
        yield* Effect.logWarning("skipped a malformed item").pipe(
          Effect.annotateLogs({ kind, id: id ?? "none" }),
        );
      }
      return { items, unreadable };
    });

const readListed = reader("listed book", ListedBook, (listed) => listed);
const readDetails = reader("book", RawBook, toBook);
const readAuthors = reader("author", RawAuthor, toAuthor);
const readSeries = reader("series", RawSeries, toSeries);
const readCollections = reader("collection", RawCollection, toCollection);

const LISTED = 500;
/** Each of these brings all its files along, and a request has 15 seconds. */
const DETAILED = 25;
/** So do these, for each Book in them. */
const GROUPED = 20;

const chunksOf = <Item>(items: ReadonlyArray<Item>, size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

const nothing: BooksLibraryPart = {
  books: [],
  unchanged: [],
  authors: [],
  series: [],
  collections: [],
  unreadable: [],
  share: 0,
};

/** Reads every library of Books that the server has as if they were one. */
export const readBooks =
  (ask: Ask): BooksAndShowsSourceService["readBooks"] =>
  (known) => {
    const readLibraries = ask("api.libraries", "/api/libraries").pipe(
      Effect.flatMap(decode(Libraries)),
      Effect.map(({ libraries }) => libraries.filter(({ mediaType }) => mediaType === "book")),
    );

    /**
     * Everything in a list, page by page. Something that leaves the list meanwhile moves the rest to
     * other pages, so it fails unless the list stayed as long as it was and each item came once.
     */
    const pages = (name: string, path: string, size: number) =>
      Stream.suspend(() => {
        const seen = new Set<string>();
        let length: number | undefined;
        return Stream.paginate(0, (page) =>
          Effect.gen(function* () {
            const { results, total } = yield* ask(name, `${path}&limit=${size}&page=${page}`).pipe(
              Effect.flatMap(decode(Page)),
            );
            length ??= total;
            if (total !== length) return yield* invalidReply();
            // What has no ID counts too. It is reported as unreadable.
            results.forEach((raw, index) =>
              seen.add(Option.getOrUndefined(idOf(raw))?.id ?? `${page}/${index}`),
            );
            const isLast = (page + 1) * size >= total;
            if (isLast && seen.size !== total) return yield* invalidReply();
            const share = total === 0 ? 1 : Math.min(1, ((page + 1) * size) / total);
            return [[{ results, share }], isLast ? Option.none() : Option.some(page + 1)] as const;
          }),
        );
      });

    const booksOf = (path: string) =>
      pages("api.libraries.items", `${path}/items?minified=1&sort=addedAt`, LISTED).pipe(
        Stream.flatMap(({ results, share }) =>
          Stream.unwrap(
            Effect.map(readListed(results), ({ items, unreadable }) => {
              const audible = items.filter(({ media }) => media.numTracks > 0);
              const changed = audible.filter((listed) => !isUnchanged(known(listed.id), listed));
              const isChanged = new Set(changed);
              const unchanged = audible.flatMap((listed) =>
                isChanged.has(listed) ? [] : [listed.id],
              );
              return Stream.concat(
                Stream.succeed({
                  ...nothing,
                  unchanged,
                  unreadable,
                  share: changed.length === 0 ? share : 0,
                }),
                Stream.fromIterable(chunksOf(changed, DETAILED)).pipe(
                  Stream.mapEffect((chunk) =>
                    Effect.gen(function* () {
                      const ids = chunk.map(({ id }) => id);
                      const { libraryItems } = yield* ask(
                        "api.items.batch.get",
                        "/api/items/batch/get",
                        { libraryItemIds: ids },
                      ).pipe(Effect.flatMap(decode(Details)));
                      const details = yield* readDetails(libraryItems);
                      const arrived = new Set(details.items.map(({ id }) => id));
                      return {
                        ...nothing,
                        books: details.items,
                        // One that the server listed and then left out may only just be gone.
                        unreadable: ids.filter((id) => !arrived.has(id)),
                        share,
                      };
                    }),
                  ),
                ),
              );
            }),
          ),
        ),
      );

    const groupsOf = (path: string) =>
      Stream.concat(
        Stream.fromEffect(
          ask("api.libraries.authors", `${path}/authors`).pipe(
            Effect.flatMap(decode(Authors)),
            Effect.flatMap(({ authors }) => readAuthors(authors)),
            Effect.map(({ items, unreadable }) => ({ ...nothing, authors: items, unreadable })),
          ),
        ),
        Stream.concat(
          pages("api.libraries.series", `${path}/series?minified=1`, GROUPED).pipe(
            Stream.mapEffect(({ results }) => readSeries(results)),
            Stream.map(({ items, unreadable }) => ({ ...nothing, series: items, unreadable })),
          ),
          pages("api.libraries.collections", `${path}/collections?minified=1`, GROUPED).pipe(
            Stream.mapEffect(({ results }) => readCollections(results)),
            Stream.map(({ items, unreadable }) => ({ ...nothing, collections: items, unreadable })),
          ),
        ),
      );

    return Stream.unwrap(
      Effect.map(readLibraries, (libraries) => {
        let share = 0;
        const parts = Stream.fromIterable(libraries.entries()).pipe(
          Stream.flatMap(([index, { id }]) => {
            const path = `/api/libraries/${encodeURIComponent(id)}`;
            return Stream.concat(booksOf(path), groupsOf(path)).pipe(
              Stream.map((part) => {
                // Never goes back, also where a part doesn't say.
                share = Math.max(share, (index + part.share) / libraries.length);
                return { ...part, share };
              }),
            );
          }),
        );
        const scans = (all: typeof libraries) =>
          all.map(({ id, lastScan }) => `${id} ${lastScan ?? ""}`).join();
        const checkEnd = Effect.flatMap(readLibraries, (after) =>
          scans(after) === scans(libraries) ? Effect.void : Effect.fail(invalidReply()),
        );
        return Stream.concat(parts, Stream.fromEffectDrain(checkEnd));
      }),
    );
  };

const readProgress = reader("progress", RawProgress, (raw) => {
  const item = raw.episodeId
    ? { kind: "episode" as const, id: raw.episodeId }
    : raw.libraryItemId && { kind: "book" as const, id: raw.libraryItemId };
  if (!item) return [];
  return [
    {
      ...item,
      positionSeconds: raw.currentTime,
      updatedAt: raw.lastUpdate,
      finished: raw.isFinished,
      dismissed: raw.hideFromContinueListening,
    },
  ];
});

export const readAllProgress = (ask: Ask): BooksAndShowsSourceService["readAllProgress"] =>
  Effect.gen(function* () {
    const { mediaProgress } = yield* ask("api.me", "/api/me").pipe(Effect.flatMap(decode(Me)));
    const { items, unreadable } = yield* readProgress(mediaProgress);
    // The ID of malformed progress isn't that of what it is about.
    return { items: items.flat(), unreadable: unreadable.map(() => undefined) };
  });
