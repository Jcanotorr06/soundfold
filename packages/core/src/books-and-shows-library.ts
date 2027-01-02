import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type { StoreApi } from "zustand/vanilla";
import { type KeptProgress, makeBookViews, progressId } from "./book-views.ts";
import { makeCheckedLibrary } from "./checked-library.ts";
import { makeCovers, type OpenCovers } from "./covers.ts";
import { hasEmptyLibrary, makeKeptItems } from "./kept-items.ts";
import type { IsGone } from "./library-copy.ts";
import { readNotes } from "./notes.ts";
import { logOperation } from "./observability.ts";
import {
  type DownloadedIds,
  followDownloaded,
  inWholeOrder,
  onlyDownloadedItems,
  onlyDownloadedShows,
} from "./only-downloaded.ts";
import { makeShowViews, NEW_FOR_MILLIS } from "./show-views.ts";
import { type FollowedSettings, makeServerLibraries } from "./server-libraries.ts";
import {
  accountChangesOf,
  type ReportLibraryProblem,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import {
  Book,
  BookCollection,
  type BooksAndShowsSourceService,
  type BooksLibraryPart,
  type Episode,
  LibraryName,
  Show,
  type ShowsLibraryPart,
} from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const HOUR = 3_600_000;

/** A change seldom comes alone, and a scan can report hundreds. */
const CHANGES_SETTLE = "10 seconds";
const CHANGES_REST = "50 seconds";

const KeptProgressSchema = Schema.Struct({
  id: Schema.String,
  positionSeconds: Schema.Finite,
  updatedAt: Schema.Finite,
  finished: Schema.Boolean,
  dismissed: Schema.Boolean,
}) satisfies Schema.Codec<KeptProgress, unknown>;

/**
 * The device's own copies of the Books and the Shows Library, with how far each Book and Episode was
 * heard. They start by themselves when the connection is signed in, wait neither for each other nor for
 * music, and work without storage too.
 */
export const startBooksAndShows = Effect.fnUntraced(function* (
  source: Pick<
    BooksAndShowsSourceService,
    "readBooks" | "readShows" | "readEpisodeNotes" | "readAllProgress" | "resolveCover"
  > &
    Partial<
      Pick<BooksAndShowsSourceService, "readBooksForHome" | "readShowsForHome" | "libraryChanges">
    >,
  connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">,
  device: {
    readonly storage: StorageService;
    readonly openCovers: OpenCovers;
    /** Which of the server's libraries this device doesn't list. */
    readonly settings?: FollowedSettings;
    readonly reportProblem?: ReportLibraryProblem;
  },
) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device.storage),
    Effect.orElseSucceed(() => noStorage),
  );
  const covers = yield* makeCovers("books-and-shows", source.resolveCover);
  const { readBooksForHome, readShowsForHome } = source;

  const names = Schema.fromJsonString(Schema.Array(LibraryName));
  const bookKinds = {
    // They say what is listed, and then the Books come first, because the library opens on them.
    libraries: makeKeptItems("books/libraries", names),
    books: makeKeptItems("books/books", Schema.fromJsonString(Schema.Array(Book))),
    // Also of Episodes, because the server gives both at once.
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
  const { progress } = bookKinds;
  const bookLibraries = makeServerLibraries(
    "books-and-shows",
    bookKinds.libraries,
    device.settings,
  );
  const { forget: forgetBooks, ...bookViews } = makeBookViews(bookKinds, bookLibraries.isHidden);
  const books = yield* makeCheckedLibrary({
    name: "books",
    storage,
    kinds: bookKinds,
    listed: [
      bookKinds.books,
      bookKinds.authors,
      bookKinds.series,
      bookKinds.collections,
      bookKinds.libraries,
    ],
    readFirst: readBooksForHome && (() => readBooksForHome),
    read: () => source.readBooks(bookKinds.books.get),
    put(part: BooksLibraryPart, put) {
      put(bookKinds.libraries, part.libraries ?? []);
      put(bookKinds.books, part.books);
      put(bookKinds.authors, part.authors);
      put(bookKinds.series, part.series);
      put(bookKinds.collections, part.collections);
    },
    forget: () => {
      bookLibraries.forget();
      forgetBooks();
    },
    reportProblem: device.reportProblem,
  });

  // Each brings along hundreds of Episodes.
  const shows = makeKeptItems("shows/shows", Schema.fromJsonString(Schema.Array(Show)), 10);
  const libraries = makeKeptItems("shows/libraries", names);
  const showLibraries = makeServerLibraries("books-and-shows", libraries, device.settings);
  /** To the hour, so that Episodes stop being new without all lists being worked out every time. */
  let now = 0;
  const {
    forget: forgetShows,
    setPlaces,
    ...showViews
  } = makeShowViews({ shows, progress }, () => now, showLibraries.isHidden);
  /** The views of only what is Downloaded, which change with the others. */
  const downloadedShowViews = new Set<{
    readonly forget: () => void;
    readonly setPlaces: typeof setPlaces;
  }>();
  const showsLibrary = yield* makeCheckedLibrary({
    name: "shows",
    storage,
    kinds: { libraries, shows },
    listed: [shows, libraries],
    readFirst: readShowsForHome && (() => readShowsForHome(now - NEW_FOR_MILLIS, shows.get)),
    read: () => source.readShows(shows.get),
    put(part: ShowsLibraryPart, put) {
      put(libraries, part.libraries ?? []);
      put(shows, part.shows);
    },
    forget: () => {
      showLibraries.forget();
      forgetShows();
      for (const here of downloadedShowViews) here.forget();
    },
    reportProblem: device.reportProblem,
  });

  yield* Effect.acquireRelease(
    Effect.sync(() => [
      bookLibraries.subscribe(() => books.changed()),
      showLibraries.subscribe(() => showsLibrary.changed()),
    ]),
    (stops) => Effect.sync(() => stops.forEach((stop) => stop())),
  );

  const noteTime = Effect.map(Clock.currentTimeMillis, (time) => {
    const hour = Math.floor(time / HOUR) * HOUR;
    if (hour === now) return;
    now = hour;
    showsLibrary.changed();
  });

  const finishedEpisodes = yield* PubSub.unbounded<string>();

  const readProgress = Effect.gen(function* () {
    // On a new device, everything that was ever finished arrives at once.
    const isFirst = progress.all().length === 0;
    const { items, unreadable } = yield* source.readAllProgress;
    const seen = new Set(unreadable.map((item) => item && progressId(item)));
    let changed = false;
    const finishedNow: Array<string> = [];
    for (const { kind, id, positionSeconds, updatedAt, finished, dismissed } of items) {
      const key = progressId({ kind, id });
      seen.add(key);
      if (kind === "episode" && finished && !isFirst && !progress.get(key)?.finished)
        finishedNow.push(id);
      if (progress.put({ id: key, positionSeconds, updatedAt, finished, dismissed }))
        changed = true;
    }
    if (!seen.has(undefined) && progress.keepOnly((id) => seen.has(id)).length > 0) changed = true;
    // Those who hear of it also look at what is known now.
    yield* PubSub.publishAll(finishedEpisodes, finishedNow);
    if (!changed) return;
    books.changed();
    showsLibrary.changed();
    yield* Effect.ignore(books.save);
  });

  const wake = yield* Queue.sliding<void>(1);
  const refresh = Effect.asVoid(Queue.offer(wake, undefined));

  /** Reads it now and whenever it is asked for, and less and less often while that fails. */
  const followProgress = Effect.gen(function* () {
    let delay = 1000;
    while (true) {
      yield* noteTime;
      const result = yield* Effect.result(
        Effect.annotateLogs(logOperation("command.library.read-progress", readProgress), {
          source: "books-and-shows",
        }),
      );
      const again =
        Result.isFailure(result) && result.failure.reason !== "sign-in-required"
          ? Effect.sleep(delay)
          : Effect.never;
      delay = Result.isSuccess(result) ? 1000 : Math.min(delay * 2, 300_000);
      yield* Effect.raceFirst(Queue.take(wake), again);
    }
  });

  const isForeground = yield* SubscriptionRef.make(true);
  const { libraryChanges } = source;

  /** Checks the libraries soon after something changed in them, but not again for every single change. */
  const followChanges = Effect.gen(function* () {
    if (!libraryChanges) return;
    const changed = yield* Queue.sliding<void>(1);
    /** Connects again and again, less and less often while that fails. */
    const listen = Effect.gen(function* () {
      let delay = 1000;
      while (true) {
        const startedAt = yield* Clock.currentTimeMillis;
        const listening = Effect.gen(function* () {
          const changes = yield* libraryChanges;
          yield* Stream.runForEach(changes, () => Queue.offer(changed, undefined));
        });
        const result = yield* Effect.result(
          Effect.annotateLogs(
            logOperation("command.library.follow-changes", Effect.scoped(listening)),
            { source: "books-and-shows" },
          ),
        );
        // The next account, or coming back to the app, starts this again.
        if (Result.isFailure(result) && result.failure.reason === "sign-in-required") return;
        // Something between here and the server can also accept a connection, and end it right away.
        const hasLasted = (yield* Clock.currentTimeMillis) - startedAt > 60_000;
        delay = hasLasted ? 1000 : Math.min(delay * 2, 300_000);
        yield* Effect.sleep(delay);
      }
    });
    const check = Effect.gen(function* () {
      yield* Queue.take(changed);
      yield* Effect.sleep(CHANGES_SETTLE);
      yield* Queue.clear(changed);
      yield* Effect.andThen(books.ask, showsLibrary.ask);
      yield* Effect.sleep(CHANGES_REST);
    });
    yield* Effect.raceFirst(
      SubscriptionRef.changes(isForeground).pipe(
        Stream.changes,
        Stream.switchMap((visible) => (visible ? Stream.fromEffectDrain(listen) : Stream.empty)),
        Stream.runDrain,
      ),
      Effect.forever(check),
    );
  });

  const keep = Effect.fnUntraced(function* (owner: SourceDetails) {
    yield* noteTime;
    yield* covers.open(device.openCovers(owner));
    bookLibraries.open(owner.address);
    showLibraries.open(owner.address);
    const keepBooks = Effect.andThen(
      // Progress is loaded with the Books.
      books.open(owner, () => showsLibrary.changed()),
      Effect.all([books.check(owner), followProgress], { concurrency: "unbounded", discard: true }),
    );
    const keepShows = Effect.andThen(showsLibrary.open(owner), showsLibrary.check(owner));
    yield* Effect.all([keepBooks, keepShows, followChanges], {
      concurrency: "unbounded",
      discard: true,
    });
  });

  const leave = Effect.sync(() => {
    covers.forget();
    books.leave();
    showsLibrary.leave();
  });
  yield* accountChangesOf(connection).pipe(
    Stream.switchMap((change) => {
      if (!change) return Stream.empty;
      return Stream.fromEffectDrain(change === "removed" ? leave : keep(change));
    }),
    Stream.runDrain,
    Effect.forkScoped,
  );

  const ownCovers = { shown: covers.shown, load: covers.load };
  return {
    books: {
      state: books.state,
      ...bookViews,
      /** The same views with only what is Downloaded, and with only what holds some of it. */
      onlyDownloaded: Effect.fnUntraced(function* (downloads: DownloadedIds) {
        const { forget, ...only } = makeBookViews(
          {
            ...bookKinds,
            books: onlyDownloadedItems(bookKinds.books, () => downloads.downloadedIds("book")),
          },
          bookLibraries.isHidden,
        );
        return {
          ...only,
          authors: inWholeOrder(bookViews.authors, () => only.authors("name")),
          series: inWholeOrder(bookViews.series, () => only.series("name")),
          collections: inWholeOrder(bookViews.collections, () => only.collections("name")),
          state: yield* followDownloaded(books.state, downloads, "book", forget),
        };
      }),
      /** Whether this account's server no longer has it. */
      isGone: (id: string, owner: SourceDetails) =>
        bookViews.book(id) === undefined && books.isMissing(id, owner),
      /** What the server no longer has, as far as this account's copy can tell. */
      goneFrom: (owner: SourceDetails): IsGone | undefined => {
        const isGone = books.isGoneFrom(owner, () =>
          hasEmptyLibrary(bookKinds.libraries.all(), bookKinds.books.all()),
        );
        return isGone && ((id, since) => !bookKinds.books.get(id) && isGone(id, since));
      },
      /** How much of each kind the copy has. */
      sizes: () => ({ Books: bookKinds.books.size(), collections: bookKinds.collections.size() }),
      /** Those that the server divides its Books into, by name, and whether this device lists them. */
      serverLibraries: bookLibraries.all,
      covers: ownCovers,
    },
    shows: {
      state: showsLibrary.state,
      ...showViews,
      /** The same of Shows, each with only its Downloaded Episodes. */
      onlyDownloaded: Effect.fnUntraced(function* (downloads: DownloadedIds) {
        const here = onlyDownloadedShows(shows, () => downloads.downloadedIds("episode"));
        const { forget: forgetViews, ...views } = makeShowViews(
          { shows: here, progress },
          () => now,
          showLibraries.isHidden,
        );
        const { setPlaces: setPlacesHere, ...only } = views;
        const forget = () => {
          here.forget();
          forgetViews();
        };
        const own = { forget, setPlaces: setPlacesHere };
        yield* Effect.acquireRelease(
          Effect.sync(() => downloadedShowViews.add(own)),
          () => Effect.sync(() => downloadedShowViews.delete(own)),
        );
        // What plays changes the library every few seconds, and only the lists of its Show.
        const state = yield* followDownloaded(
          showsLibrary.state,
          downloads,
          "episode",
          forget,
          () => {},
        );
        return {
          ...only,
          shows: inWholeOrder(showViews.shows, () => only.shows("name")),
          state,
        };
      }),
      /** Whether this account's server no longer has the Episode. */
      isGone: ({ id, showId }: Pick<Episode, "id" | "showId">, owner: SourceDetails) =>
        showViews.episode(id) === undefined && showsLibrary.isMissing(showId, owner),
      /** The same of Episodes, as far as this account's copy can tell. */
      goneFrom: (owner: SourceDetails) => {
        const isGone = showsLibrary.isGoneFrom(owner, () =>
          hasEmptyLibrary(libraries.all(), shows.all()),
        );
        return (
          isGone &&
          (({ id, showId }: Pick<Episode, "id" | "showId">, since: number) => {
            const show = shows.get(showId);
            if (!show) return isGone(showId, since);
            // With fewer than the server counts, one of them couldn't be read.
            const isAll = show.episodes.length >= show.episodeCount;
            return isAll && !show.episodes.some((one) => one.id === id) && isGone(id, since);
          })
        );
      },
      sizes: () => ({
        Shows: shows.size(),
        Episodes: shows.all().reduce((sum, { episodes }) => sum + episodes.length, 0),
      }),
      /** The same of its Shows. */
      serverLibraries: showLibraries.all,
      covers: ownCovers,
      /** Shows how far each Episode was heard on this device, before the server knows. */
      followPlaces: (places: Parameters<typeof setPlaces>[0]) => {
        for (const here of downloadedShowViews) here.setPlaces(places);
        if (setPlaces(places)) showsLibrary.changed(false);
      },
      /** The ID of each Episode that turns out to be finished on the server. It was heard here or elsewhere. */
      finished: Stream.fromPubSub(finishedEpisodes),
      /** An Episode's notes, which aren't kept. Without any, there are none in it. */
      readNotes: (episode: Pick<Episode, "id" | "showId">) =>
        logOperation(
          "command.library.read-notes",
          Effect.map(source.readEpisodeNotes(episode), (notes) => readNotes(notes ?? "")),
        ),
    },
    /** Whether the Shows and the progress are this account's. */
    isOpenFor: (owner: SourceDetails) => books.isOpenFor(owner) && showsLibrary.isOpenFor(owner),
    /** Reads progress again. */
    refresh,
    /** Reads progress and only these Shows again, and waits for it, also while nobody sees the app. */
    checkShows: (owner: SourceDetails, showIds: ReadonlyArray<string>) =>
      Effect.annotateLogs(
        logOperation(
          "command.library.check-new-episodes",
          Effect.andThen(
            readProgress,
            showsLibrary.readSome(owner, source.readShows(shows.get, new Set(showIds))),
          ),
        ),
        { source: "books-and-shows" },
      ),
    retryLibraries: Effect.andThen(books.retry, showsLibrary.retry),
    /** Reads everything again, and waits until that has succeeded or failed. */
    checkAll: Effect.all([refresh, books.checkAll, showsLibrary.checkAll], {
      concurrency: "unbounded",
      discard: true,
    }),
    setForeground: (visible: boolean) =>
      Effect.all(
        [
          visible ? refresh : Effect.void,
          books.setForeground(visible),
          showsLibrary.setForeground(visible),
          SubscriptionRef.set(isForeground, visible),
        ],
        { discard: true },
      ),
  };
});

type BooksAndShows = Effect.Success<ReturnType<typeof startBooksAndShows>>;
export type RunningBooksLibrary = BooksAndShows["books"];
export type RunningShowsLibrary = BooksAndShows["shows"];
