import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type { StoreApi } from "zustand/vanilla";
import type { makeCovers } from "./covers.ts";
import type { Notice } from "./notices.ts";
import { type Settings, speedChoices } from "./settings.ts";
import { isSameAccount, type SourceDetails, type SourceStatus } from "./source-connection.ts";
import { Book, type Progress } from "./sources.ts";
import { noStorage, Storage, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

export type BookSettings = Pick<
  Settings,
  "bookSpeed" | "bookBackSeconds" | "bookForwardSeconds" | "goBackOnResume"
>;
export interface BookmarkSpot {
  readonly bookId: string;
  readonly positionSeconds: number;
  readonly chapter?: { readonly title: string; readonly number: number };
  readonly savedTitle?: string;
}

/** What the core needs to play Books and to keep each one's Place on the device. */
export interface BooksOnDeviceService {
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly library: {
    readonly book: (id: string) => Book | undefined;
    readonly progress: (id: string) => Progress | undefined;
    readonly covers: Pick<Effect.Success<ReturnType<typeof makeCovers>>, "shown" | "load">;
  };
  readonly storage: StorageService;
  readonly settings: Pick<StoreApi<BookSettings>, "getState" | "subscribe">;
  readonly refreshProgress?: Effect.Effect<void>;
  /** A localized title for a bookmark saved from a media control outside the app. */
  readonly bookmarkTitle?: (spot: BookmarkSpot) => string;
  readonly notices: {
    readonly show: (notice: Notice) => Effect.Effect<void>;
    readonly clear: (cause: Notice["type"]) => Effect.Effect<void>;
    readonly isHeld?: (type: Notice["type"]) => boolean;
  };
}

export const BooksOnDevice = Context.Service<BooksOnDeviceService>("@soundfold/core/BooksOnDevice");

const BookPlace = Schema.Struct({
  bookId: Schema.String,
  positionSeconds: Schema.Finite,
  finished: Schema.Boolean,
  /** When it was last heard or moved in on this device, or 0 if never. */
  leftAt: Schema.Finite,
  /** The last observed server progress. Null means it had never been played. */
  serverTime: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  /** Pending progress is saved in the same write as the local Place. */
  pending: Schema.optionalKey(
    Schema.Struct({
      durationSeconds: Schema.Finite,
      sent: Schema.optionalKey(
        Schema.Struct({ positionSeconds: Schema.Finite, finished: Schema.Boolean }),
      ),
    }),
  ),
  /** Missing while the Book has no speed of its own. */
  speed: Schema.optionalKey(Schema.Finite),
});
export type BookPlace = typeof BookPlace.Type;

const Owner = { address: Schema.String, username: Schema.String };
/** All in one record, because they are few and small, and the pages need them at once. */
const PLACES = { area: "places", key: "books/places" } as const;
const PlacesRecord = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ ...Owner, ...BookPlace.fields })),
);
/** The whole Book, so that playing never waits for the library. */
const CURRENT = { area: "places", key: "books/current" } as const;
const CurrentRecord = Schema.fromJsonString(Schema.Struct({ ...Owner, book: Book }));

type OwnedPlace = (typeof PlacesRecord.Type)[number];
type CurrentBook = typeof CurrentRecord.Type;

const withPlace = (places: ReadonlyArray<OwnedPlace>, place: OwnedPlace) => [
  place,
  ...places.filter((other) => other.bookId !== place.bookId || !isSameAccount(other, place)),
];

/** Saves where the listener is in each Book, and which one is current, and finds them again. */
export const openBookPlaces = Effect.fnUntraced(function* (device: StorageService) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device),
    Effect.orElseSucceed(() => noStorage),
  );
  const turn = yield* Semaphore.make(1);
  /** Of every account. */
  let places: ReadonlyArray<OwnedPlace> = [];
  let savedPlaces = places;
  let current: CurrentBook | undefined;
  let savedCurrent = current;
  let isRead = false;

  const readPlaces = Effect.gen(function* () {
    const stored = yield* storage.read(PLACES);
    const found = Schema.decodeUnknownOption(PlacesRecord)(stored);
    savedPlaces = Option.getOrElse(found, () => []);
    // Usually there are none yet. After a failed read, there can be newer ones.
    places = places.reduce(withPlace, savedPlaces);
    isRead = true;
    return stored === undefined || Option.isSome(found);
  });

  const write = Effect.suspend(() => {
    const [saving, savingCurrent] = [places, current];
    const changes = [
      ...(saving === savedPlaces ? [] : [{ ...PLACES, value: JSON.stringify(saving) }]),
      ...(savingCurrent === savedCurrent
        ? []
        : [{ ...CURRENT, value: savingCurrent && JSON.stringify(savingCurrent) }]),
    ];
    if (changes.length === 0) return Effect.void;
    return storage.write(changes).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          savedPlaces = saving;
          savedCurrent = savingCurrent;
        }),
      ),
    );
  });

  return {
    /** Reads what was kept, whoever it belongs to. Says whether it was in order. */
    read: Effect.gen(function* () {
      const isInOrder = yield* Effect.catch(readPlaces, () =>
        Effect.as(Effect.logError("book-places.read"), true),
      );
      const book = Schema.decodeUnknownOption(CurrentRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(CURRENT))),
      );
      if (Option.isSome(book)) savedCurrent = current = book.value;
      return isInOrder;
    }),
    current: () => current,
    setCurrent: (owner: SourceDetails, book: Book) => {
      if (current?.book === book && isSameAccount(current, owner)) return;
      current = { address: owner.address, username: owner.username, book };
    },
    leaveCurrent: () => {
      current = undefined;
    },
    get: (owner: SourceDetails, id: string): BookPlace | undefined =>
      places.find((place) => place.bookId === id && isSameAccount(place, owner)),
    of: (owner: SourceDetails): ReadonlyMap<string, BookPlace> =>
      new Map(
        places.filter((place) => isSameAccount(place, owner)).map((place) => [place.bookId, place]),
      ),
    put: ({ address, username }: SourceDetails, place: BookPlace) => {
      places = withPlace(places, { address, username, ...place });
    },
    /**
     * Saves one at a time, and always the latest. Places that couldn't be read are read first, because
     * they would be overwritten.
     */
    save: turn.withPermit(
      Effect.andThen(
        Effect.suspend(() => (isRead ? Effect.void : readPlaces)),
        write,
      ),
    ),
  };
});

/** Where a Book goes on, by what the device and the server know about it. */
export function whereBookGoesOn(
  { durationSeconds }: Pick<Book, "durationSeconds">,
  place: BookPlace | undefined,
  progress: Progress | undefined,
) {
  // Only what the server hadn't said before can be newer, however wrong its clock is.
  const isElsewhere =
    progress !== undefined &&
    (!place ||
      (progress.updatedAt > (place.serverTime ?? -Infinity) &&
        (progress.finished || progress.updatedAt > place.leftAt)));
  const { positionSeconds = 0, finished = false } = (isElsewhere ? progress : place) ?? {};
  const isOver = finished || positionSeconds >= durationSeconds;
  return {
    positionSeconds: isOver ? 0 : Math.max(0, positionSeconds),
    isElsewhere,
    finished: isOver,
  };
}

/** Whether a Book was begun on any device and not finished, so that playing it resumes it. */
export const isBookBegun = (...known: Parameters<typeof whereBookGoesOn>) =>
  whereBookGoesOn(...known).positionSeconds > 0;

/** Whether the latest known Place marks this Book as finished. */
export const isBookFinished = (...known: Parameters<typeof whereBookGoesOn>) =>
  whereBookGoesOn(...known).finished;

const MINUTE = 60_000;

/** How far resuming goes back. docs/listening.md#resuming */
export function secondsBack(awayMillis: number, isElsewhere = false) {
  if (isElsewhere || awayMillis >= 60 * MINUTE) return 30;
  return awayMillis >= MINUTE ? 10 : 0;
}

/** The choice that comes closest. */
export const toSpeed = (speed: number) =>
  speedChoices.reduce((closest, choice) =>
    Math.abs(choice - speed) < Math.abs(closest - speed) ? choice : closest,
  );

/** The speeds that one press goes through. docs/android-auto.md#playing */
const speedSteps = [1, 1.2, 1.5, 1.8, 2];
export const nextSpeed = (speed: number) => speedSteps.find((step) => step > speed) ?? 1;

/** A player can land this far from the place that it was asked for. */
export const LANDING_SECONDS = 0.5;

/** The Chapter at a position, or -1 before the first one. */
export const chapterAt = ({ chapters }: Pick<Book, "chapters">, positionSeconds: number) =>
  chapters.findLastIndex(({ startSeconds }) => startSeconds <= positionSeconds + LANDING_SECONDS);
