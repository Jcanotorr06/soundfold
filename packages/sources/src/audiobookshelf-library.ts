import {
  MOST_ADDED,
  type Book,
  type BookCollection,
  type BooksAndShowsSourceService,
  type BooksLibraryPart,
  type LibraryName,
  type SpokenMedia,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import {
  type Ask,
  AudioFormat,
  changedItems,
  chunksOf,
  coverIdOf,
  decode,
  everyLibrary,
  formatsOf,
  itemsInFull,
  librariesOf,
  libraryPath,
  list,
  pages,
  begunAndNew,
  readBegun,
  readMe,
  text,
} from "./audiobookshelf-lists.ts";
import { reader } from "./read-items.ts";

const Authors = Schema.Struct({ authors: list });

/** A Book as the server lists it, which is only enough to tell whether it changed. */
const ListedBook = Schema.Struct({
  id: Schema.NonEmptyString,
  updatedAt: Schema.Finite,
  media: Schema.Struct({
    numTracks: Schema.Int,
    metadata: Schema.Struct({ authorName: text, narratorName: text, seriesName: text }),
  }),
});
const Newest = Schema.Struct({ results: list });
const NewestBook = Schema.Struct({ ...ListedBook.fields, addedAt: Schema.Finite });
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
    tracks: Schema.Array(Schema.Struct({ duration: Schema.Finite, ...AudioFormat.fields })),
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
    formats: formatsOf(media.tracks),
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
 * Whether the device has the Book as it is listed. Renaming an author, a narrator or a series doesn't
 * count as a change of the Book, so their names are compared too.
 */
function isUnchanged(book: Book | undefined, { updatedAt, media }: typeof ListedBook.Type) {
  // One from an older app lacks its formats.
  if (book?.updatedAt !== updatedAt || !book.formats) return false;
  const { authorName, narratorName, seriesName } = media.metadata;
  const series = book.series.map(({ title, sequence }) =>
    sequence === undefined ? title : `${title} #${sequence}`,
  );
  return (
    book.authors.join(", ") === authorName &&
    book.narrators.join(", ") === narratorName &&
    series.join(", ") === seriesName
  );
}

const readListed = reader("listed book", ListedBook, (listed) => listed);
const readNewest = reader("listed book", NewestBook, (listed) => listed);
const readDetails = reader("book", RawBook, toBook);
const readAuthors = reader("author", RawAuthor, toAuthor);
const readSeries = reader("series", RawSeries, toSeries);
const readCollections = reader("collection", RawCollection, toCollection);

/** Each of these brings all its files along. */
const DETAILED = 25;
/** So do these, for each Book in them. */
const GROUPED = 20;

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
    const booksOf = (path: string) =>
      changedItems(ask, path, {
        readListed: (raws) =>
          Effect.map(readListed(raws), ({ items, unreadable }) => ({
            items: items.filter(({ media }) => media.numTracks > 0),
            unreadable,
          })),
        isUnchanged: (listed) => isUnchanged(known(listed.id), listed),
        readDetails,
        atOnce: DETAILED,
      }).pipe(Stream.map(({ items, ...part }) => ({ ...nothing, ...part, books: items })));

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
          pages(ask, "api.libraries.series", `${path}/series?minified=1`, GROUPED).pipe(
            Stream.mapEffect(({ results }) => readSeries(results)),
            Stream.map(({ items, unreadable }) => ({ ...nothing, series: items, unreadable })),
          ),
          pages(ask, "api.libraries.collections", `${path}/collections?minified=1`, GROUPED).pipe(
            Stream.mapEffect(({ results }) => readCollections(results)),
            Stream.map(({ items, unreadable }) => ({ ...nothing, collections: items, unreadable })),
          ),
        ),
      );

    return everyLibrary(ask, "book", (path) => Stream.concat(booksOf(path), groupsOf(path)));
  };

/** The Books that were begun, and the newest of every library together, without what fails. */
export const readBooksForHome = (ask: Ask): BooksAndShowsSourceService["readBooksForHome"] => {
  const newestIn = ({ id }: { readonly id: string }) =>
    ask(
      "api.libraries.items",
      `${libraryPath(id)}/items?minified=1&sort=addedAt&desc=1&limit=${MOST_ADDED}&page=0`,
    ).pipe(
      Effect.flatMap(decode(Newest)),
      Effect.flatMap(({ results }) => readNewest(results)),
      Effect.map(({ items }) => items),
      Effect.orElseSucceed(() => []),
    );
  const newest = librariesOf(ask, "book").pipe(
    Effect.flatMap((libraries) => Effect.forEach(libraries, newestIn, { concurrency: 4 })),
    Effect.map((lists) =>
      lists
        .flat()
        .filter(({ media }) => media.numTracks > 0)
        .sort((one, other) => other.addedAt - one.addedAt)
        .slice(0, MOST_ADDED)
        .map(({ id }) => id),
    ),
  );
  return Stream.unwrap(
    Effect.map(begunAndNew(readBegun(ask, "book"), newest), (ids) =>
      Stream.fromIterable(chunksOf(ids, DETAILED)).pipe(
        Stream.mapEffect((chunk) =>
          itemsInFull(ask, readDetails, chunk).pipe(
            Effect.orElseSucceed(() => ({ items: [], unreadable: chunk })),
            Effect.map(({ items, unreadable }) => ({
              ...nothing,
              books: items.filter(({ durationSeconds }) => durationSeconds > 0),
              unreadable,
            })),
          ),
        ),
      ),
    ),
  );
};

const ProgressItem = Schema.Struct({ libraryItemId: text, episodeId: text });
function progressItem({ libraryItemId, episodeId }: typeof ProgressItem.Type) {
  if (episodeId) return { kind: "episode" as const, id: episodeId };
  return libraryItemId ? { kind: "book" as const, id: libraryItemId } : undefined;
}

const isProgress = Schema.is(RawProgress);
const toProgress = (raw: typeof RawProgress.Type) => ({
  positionSeconds: raw.currentTime,
  updatedAt: raw.lastUpdate,
  finished: raw.isFinished,
  dismissed: raw.hideFromContinueListening,
});

const readProgressList = reader("progress", RawProgress, (raw) => {
  const item = progressItem(raw);
  return item ? [{ ...item, ...toProgress(raw) }] : [];
});

export const readAllProgress = (ask: Ask): BooksAndShowsSourceService["readAllProgress"] =>
  Effect.gen(function* () {
    const { mediaProgress } = yield* readMe(ask);
    const { items } = yield* readProgressList(mediaProgress);
    // By what the progress is of, because its own ID says nothing about that.
    const unreadable = mediaProgress
      .filter((raw) => !isProgress(raw))
      .map((raw) =>
        Option.getOrUndefined(
          Option.map(Schema.decodeUnknownOption(ProgressItem)(raw), progressItem),
        ),
      );
    return { items: items.flat(), unreadable };
  });

/** The server keeps an Episode's progress with its Show. */
const progressPath = (item: SpokenMedia) =>
  (item.kind === "book" ? [item.id] : [item.showId, item.id]).reduce(
    (path, id) => `${path}/${encodeURIComponent(id)}`,
    "/api/me/progress",
  );

export const readProgress =
  (ask: Ask): BooksAndShowsSourceService["readProgress"] =>
  (item) =>
    ask("api.me.progress.read", progressPath(item)).pipe(
      Effect.flatMap(decode(RawProgress)),
      Effect.map(toProgress),
      Effect.catchIf(
        ({ reason }) => reason === "missing",
        () => Effect.undefined,
      ),
    );

export const saveProgress =
  (ask: Ask): BooksAndShowsSourceService["saveProgress"] =>
  (item, { durationSeconds, positionSeconds, finished, dismissed }) =>
    Effect.asVoid(
      ask(
        "api.me.progress.save",
        progressPath(item),
        {
          duration: durationSeconds,
          currentTime: positionSeconds,
          progress: durationSeconds > 0 ? positionSeconds / durationSeconds : 0,
          hideFromContinueListening: dismissed,
          // Explicitly unfinishing resets currentTime. A nonzero Place updates the server's progress
          // percentage and clears a previous finish when the listener plays the Book again.
          ...(finished || positionSeconds === 0 ? { isFinished: finished } : {}),
          ...(finished ? {} : { markAsFinishedTimeRemaining: 0 }),
        },
        "PATCH",
      ),
    );

/** Changes nothing else, because another device can have moved the Place meanwhile. */
export const dismiss =
  (ask: Ask): BooksAndShowsSourceService["dismiss"] =>
  (item) =>
    Effect.asVoid(
      ask(
        "api.me.progress.dismiss",
        progressPath(item),
        // Without the second one, the server finishes what has less than 10 seconds left.
        { hideFromContinueListening: true, markAsFinishedTimeRemaining: 0 },
        "PATCH",
      ),
    );
