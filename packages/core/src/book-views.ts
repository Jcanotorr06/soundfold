import { howFar, type NextInSeries, type SpokenPlace } from "./spoken-places.ts";
import { addTo, type Group, makeGroup, makeMemo } from "./groups.ts";
import type { makeKeptItems } from "./kept-items.ts";
import {
  later,
  type LibraryOrder,
  noteTime,
  sequenceNumber,
  sortByName,
  sortBySequence,
  sortItems,
} from "./sorting.ts";
import type { Book, BookCollection, LibraryName, Progress, SpokenItem } from "./sources.ts";

/** An author, a series or a collection, with its Books. */
export type BookGroup = Group & { readonly books: ReadonlyArray<Book> };

export type UnfinishedBook = {
  readonly book: Book;
  readonly secondsLeft: number;
  /** How much of it was heard, from 0 to 1. */
  readonly share: number;
  /** On any device. */
  readonly lastHeardAt?: number;
};

/** A series that a Book is in, and which one of it the Book is. */
type InSeries = Pick<LibraryName, "id" | "title"> & { readonly sequence?: string };

/** One item's progress, by what `progressId` gives. */
export type KeptProgress = Progress & { readonly id: string };
export const progressId = ({ kind, id }: SpokenItem) => `${kind}/${id}`;
/** The Episode that progress is of. Missing for that of a Book. */
export const episodeIdOf = (key: string) => /^episode\/(.*)$/su.exec(key)?.[1];

type Kept<Item extends { readonly id: string }> = Pick<
  ReturnType<typeof makeKeptItems<Item>>,
  "all" | "get"
>;

/**
 * A server that divides its Books keeps the authors and series of each part apart, so only their names
 * can tell that two are the same.
 */
const idOf = (name: string) => name.trim().toLowerCase();

/** What the server knows about each name. One that has a picture goes before one that doesn't. */
function byName(names: ReadonlyArray<LibraryName>) {
  const known = new Map<string, LibraryName>();
  for (const name of sortByName(names)) {
    const id = idOf(name.title);
    const other = known.get(id);
    if (!other || (other.coverId === undefined && name.coverId !== undefined)) known.set(id, name);
  }
  return known;
}

/** A Book's Chapters with how long each one is, because only where they start is known. */
export const chaptersOf = ({ chapters, durationSeconds }: Book) =>
  chapters.map(({ title, startSeconds }, index) => ({
    title,
    startSeconds,
    durationSeconds: Math.max(
      0,
      (chapters[index + 1]?.startSeconds ?? durationSeconds) - startSeconds,
    ),
  }));

/**
 * What the screens show of the Books. Each list is worked out when a screen asks for it, and is the same
 * one until something in it changes, so that screens can compare them.
 */
export function makeBookViews(
  kept: {
    readonly books: Kept<Book>;
    readonly authors: Kept<LibraryName>;
    readonly series: Kept<LibraryName>;
    readonly collections: Kept<BookCollection>;
    readonly progress: Kept<KeptProgress>;
  },
  /** Whether it is in a library that this device doesn't list. Its own page still shows it. */
  isHidden: (item: Pick<LibraryName, "libraryId">) => boolean = () => false,
) {
  const listed = (books: ReadonlyArray<Book>) => books.filter((book) => !isHidden(book));

  type Kind = "authors" | "series" | "collections";
  const lists = makeMemo<LibraryOrder, ReadonlyArray<Book>>();
  const groups = makeMemo<Kind, ReadonlyMap<string, BookGroup>>();
  const groupLists = makeMemo<`${Kind} ${LibraryOrder}`, ReadonlyArray<BookGroup>>();
  const credited = makeMemo<string, ReadonlyArray<BookGroup>>();
  const inSeries = makeMemo<string, ReadonlyArray<InSeries>>();
  const unfinished = makeMemo<"all", ReadonlyArray<UnfinishedBook>>();
  let lastPlaces: ReadonlyMap<string, SpokenPlace> | undefined;

  const progressOf = ({ id }: Pick<Book, "id">) =>
    kept.progress.get(progressId({ kind: "book", id }));

  function playTimes(books: ReadonlyArray<Book>) {
    const times = new Map<string, number>();
    for (const book of books) noteTime(times, book.id, progressOf(book)?.updatedAt);
    return times;
  }

  const booksIn = (order: LibraryOrder): ReadonlyArray<Book> =>
    lists.get(order, () =>
      order === "name"
        ? sortByName(listed(kept.books.all()))
        : sortItems(booksIn("name"), order, playTimes(booksIn("name"))),
    );

  function group(name: LibraryName, books: ReadonlyArray<Book>): BookGroup {
    const playedAt = books.reduce<number | undefined>(
      (latest, book) => later(latest, progressOf(book)?.updatedAt),
      undefined,
    );
    return { ...makeGroup(name, books, playedAt), books };
  }

  /** Those that the Books name, with what the server knows about them. */
  function groupBy(
    namesOf: (book: Book) => ReadonlyArray<string>,
    known: ReadonlyMap<string, LibraryName>,
    inOrder: (books: ReadonlyArray<Book>, id: string) => ReadonlyArray<Book> = (books) => books,
  ) {
    const booksOf = new Map<string, Array<Book>>();
    const titles = new Map<string, string>();
    for (const book of booksIn("name")) {
      const names = new Map(namesOf(book).map((title) => [idOf(title), title]));
      for (const [id, title] of names) {
        addTo(booksOf, id, book);
        if (!titles.has(id)) titles.set(id, title);
      }
    }
    return new Map(
      Array.from(booksOf, ([id, books]) => {
        const name = { title: titles.get(id) ?? id, ...known.get(id), id };
        return [id, group(name, inOrder(books, id))];
      }),
    );
  }

  const work: Readonly<Record<Kind, () => ReadonlyMap<string, BookGroup>>> = {
    authors: () => groupBy(({ authors }) => authors, byName(kept.authors.all())),
    series: () =>
      groupBy(
        ({ series }) => series.map(({ title }) => title),
        byName(kept.series.all()),
        (books, id) =>
          sortBySequence(
            books,
            (book) => book.series.find(({ title }) => idOf(title) === id)?.sequence,
          ),
      ),
    collections: () =>
      new Map(
        kept.collections.all().flatMap(({ bookIds, ...name }) => {
          const books = listed(bookIds.flatMap((id) => kept.books.get(id) ?? []));
          return books.length === 0 ? [] : [[name.id, group(name, books)] as const];
        }),
      ),
  };
  const all = (kind: Kind) => groups.get(kind, work[kind]);
  const groupsIn = (kind: Kind) => (order: LibraryOrder) =>
    groupLists.get(`${kind} ${order}`, () => sortItems(sortByName(all(kind).values()), order));
  const groupWith = (kind: Kind) => (id: string) => all(kind).get(id);

  return {
    books: booksIn,
    book: kept.books.get,
    /** How far the server says a Book was heard, on any device. */
    progress: (id: string) => progressOf({ id }),
    authors: groupsIn("authors"),
    series: groupsIn("series"),
    collections: groupsIn("collections"),
    /** An author with their Books, by name. */
    author: groupWith("authors"),
    /** A series with its Books, by their number in it. */
    oneSeries: groupWith("series"),
    /** A collection with its Books, in its own order. */
    collection: groupWith("collections"),
    /** The authors that a Book names. */
    authorsOf: (names: ReadonlyArray<string>) =>
      credited.get(names.join("\n"), () =>
        Array.from(new Set(names.map(idOf))).flatMap((id) => all("authors").get(id) ?? []),
      ),
    seriesOf: (book: Book) =>
      inSeries.get(book.id, () =>
        book.series.map((series) => ({ ...series, id: idOf(series.title) })),
      ),
    /** The next Book by number that isn't finished, and what it is in the series that both are in. */
    nextInSeries: (book: Book, isFinished: (other: Book) => boolean): NextInSeries | undefined => {
      for (const { title, sequence } of book.series) {
        const number = sequenceNumber(sequence);
        if (number === undefined) continue;
        for (const other of all("series").get(idOf(title))?.books ?? []) {
          const series = other.series.find((one) => idOf(one.title) === idOf(title));
          if (series && (sequenceNumber(series.sequence) ?? 0) > number && !isFinished(other))
            return { book: other, series };
        }
      }
      return undefined;
    },
    /** What was begun and not Dismissed, including Places saved on this device. */
    unfinished: (places?: ReadonlyMap<string, SpokenPlace>) => {
      if (places !== lastPlaces) unfinished.forget();
      lastPlaces = places;
      return unfinished.get("all", () => {
        const times = new Map<string, number>();
        const inProgress = new Map<string, UnfinishedBook>();
        const books = booksIn("name");
        for (const book of books) {
          const { begun, dismissed, share, secondsLeft, lastHeardAt } = howFar(
            book,
            places?.get(book.id),
            progressOf(book),
          );
          if (!begun || dismissed) continue;
          noteTime(times, book.id, lastHeardAt);
          inProgress.set(book.id, {
            book,
            secondsLeft,
            share,
            ...(lastHeardAt === undefined ? {} : { lastHeardAt }),
          });
        }
        return sortItems(
          books.filter(({ id }) => inProgress.has(id)),
          "recently-played",
          times,
        ).flatMap(({ id }) => inProgress.get(id) ?? []);
      });
    },

    /** Call this when something changes, so that the lists are worked out again. */
    forget: () => {
      for (const memo of [lists, groups, groupLists, credited, inSeries, unfinished]) memo.forget();
    },
  };
}
