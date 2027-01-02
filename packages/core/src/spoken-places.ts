import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import type * as Stream from "effect/Stream";
import type { StoreApi } from "zustand/vanilla";
import type { makeCovers } from "./covers.ts";
import type { RunningDownloads } from "./downloads.ts";
import type { Notice, NoticeCause } from "./notices.ts";
import { logProblem } from "./observability.ts";
import { type Medium, mediums } from "./player.ts";
import { type Settings, speedChoices } from "./settings.ts";
import {
  isSameAccount,
  type ReportSourceWork,
  type SourceDetails,
  type SourceStatus,
} from "./source-connection.ts";
import { Book, Episode, type Progress, type SpokenItem, type SpokenMedia } from "./sources.ts";
import { noStorage, Storage, StorageFailure, type StorageService } from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

export type SpokenSettings = Pick<
  Settings,
  | "bookSpeed"
  | "bookBackSeconds"
  | "bookForwardSeconds"
  | "showSpeed"
  | "showBackSeconds"
  | "showForwardSeconds"
  | "goBackOnResume"
>;

/** An Episode with what the player shows of its Show. */
export const EpisodeInShow = Schema.Struct({
  ...Episode.fields,
  show: Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    coverId: Schema.optionalKey(Schema.String),
  }),
});
export type EpisodeInShow = typeof EpisodeInShow.Type;

/** What has one Place of its own. The same rules apply to both. */
export type Spoken = Book | EpisodeInShow;
export const isEpisode = (spoken: Spoken): spoken is EpisodeInShow => "showId" in spoken;
export const mediumOf = (spoken: Spoken) => (isEpisode(spoken) ? "podcast" : "audiobook");
/** Which one it is, on the server and among the Places. */
export const mediaOf = (spoken: Spoken): SpokenMedia =>
  isEpisode(spoken)
    ? { kind: "episode", id: spoken.id, showId: spoken.showId }
    : { kind: "book", id: spoken.id };

type SpokenLibrary = {
  /** Changes with anything in the library, such as progress from another device. */
  readonly state: Pick<StoreApi<unknown>, "subscribe">;
  readonly progress: (id: string) => Progress | undefined;
};

export interface BookmarkSpot {
  readonly bookId: string;
  readonly positionSeconds: number;
  readonly chapter?: { readonly title: string; readonly number: number };
  readonly savedTitle?: string;
}

/** A Book that comes after another in a series, and what it is in there. */
export type NextInSeries = { readonly book: Book; readonly series: Book["series"][number] };

/** What the core needs to play Books and Episodes and to keep each one's Place on the device. */
export interface SpokenOnDeviceService {
  readonly connection: Pick<StoreApi<SourceStatus>, "getState" | "subscribe">;
  readonly library: {
    readonly books: SpokenLibrary & {
      readonly book: (id: string) => Book | undefined;
      /** Whether this account's server no longer has it. Without this, everything counts as still there. */
      readonly isGone?: (id: string, owner: SourceDetails) => boolean;
      /** The next one by number in a series that the Book is in, leaving out those that are finished. */
      readonly nextInSeries: (
        book: Book,
        isFinished: (other: Book) => boolean,
      ) => NextInSeries | undefined;
      /** Those of Shows too. */
      readonly covers: Pick<Effect.Success<ReturnType<typeof makeCovers>>, "shown" | "load">;
    };
    readonly shows: SpokenLibrary & {
      readonly episode: (id: string) => EpisodeInShow | undefined;
      readonly isGone?: (episode: Pick<Episode, "id" | "showId">, owner: SourceDetails) => boolean;
      /** The next newer Episode of the same Show that isn't finished. */
      readonly nextInShow: (episode: EpisodeInShow) => EpisodeInShow | undefined;
      /** The ID of each Episode that turns out to be finished on the server. */
      readonly finished: Stream.Stream<string>;
      /** Hears where the listener is in each Episode, by its ID, whenever that changes. */
      readonly followPlaces: (places: ReadonlyMap<string, SpokenPlace>) => void;
    };
  };
  readonly storage: StorageService;
  /** What can be played from this device. */
  readonly downloads?: Pick<RunningDownloads, "find">;
  readonly settings: Pick<StoreApi<SpokenSettings>, "getState" | "subscribe">;
  readonly refreshProgress?: Effect.Effect<void>;
  readonly reportPending?: ReportSourceWork;
  /** A localized title for a bookmark saved from a media control outside the app. */
  readonly bookmarkTitle?: (spot: BookmarkSpot) => string;
  readonly notices: {
    readonly show: (notice: Notice) => Effect.Effect<void>;
    readonly clear: (cause: NoticeCause) => Effect.Effect<void>;
    readonly isHeld?: (type: Notice["type"]) => boolean;
  };
}

export const SpokenOnDevice = Context.Service<SpokenOnDeviceService>(
  "@soundfold/core/SpokenOnDevice",
);

const PlaceOnServer = Schema.Struct({ positionSeconds: Schema.Finite, finished: Schema.Boolean });

const SpokenPlace = Schema.Struct({
  item: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("book"), id: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("episode"), id: Schema.String, showId: Schema.String }),
  ]),
  positionSeconds: Schema.Finite,
  finished: Schema.Boolean,
  /** When it was last heard or moved in on this device, or 0 if never. */
  leftAt: Schema.Finite,
  /** The last pause came from the sleep timer. */
  slept: Schema.optionalKey(Schema.Boolean),
  /** The last observed server progress. Null means it had never been played. */
  serverTime: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  /** What the server's Place was then. Its time also moves when something is only Dismissed. */
  serverPlace: Schema.optionalKey(PlaceOnServer),
  /** Dismissed on this device, and not played here since. */
  dismissed: Schema.optionalKey(
    Schema.Struct({
      at: Schema.Finite,
      /** The server's own time of it, or 0 if it wasn't sent. Missing until that is settled. */
      serverTime: Schema.optionalKey(Schema.Finite),
      /** The time that the server's Place had before. */
      placeTime: Schema.optionalKey(Schema.Finite),
    }),
  ),
  /** Pending progress is saved in the same write as the local Place. */
  pending: Schema.optionalKey(
    Schema.Struct({
      durationSeconds: Schema.Finite,
      sent: Schema.optionalKey(PlaceOnServer),
    }),
  ),
  /**
   * What the server has while nobody can tell whether that or the Place here was heard last. The server's is
   * the one that is shared. The one here is kept and offered, until the listener plays on from either.
   * docs/failures-and-diagnostics.md#progress-cant-be-verified
   */
  unsettled: Schema.optionalKey(
    Schema.Struct({ ...PlaceOnServer.fields, updatedAt: Schema.NullOr(Schema.Finite) }),
  ),
  /** Missing while the Book has no speed of its own. An Episode has that of its Show. */
  speed: Schema.optionalKey(Schema.Finite),
});
export type SpokenPlace = typeof SpokenPlace.Type;

const Owner = { address: Schema.String, username: Schema.String };
/**
 * All in one record, because they are few and small, and the pages need them at once. Those of Episodes
 * are in it too.
 */
const PLACES = { area: "places", key: "books/places" } as const;
const PlacesRecord = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ ...Owner, ...SpokenPlace.fields })),
);
/** The last Book and the last Episode, whole, so that playing never waits for the library. */
const LAST = { area: "places", key: "books/current" } as const;
const LastRecord = Schema.fromJsonString(
  Schema.Struct({
    ...Owner,
    book: Schema.optionalKey(Book),
    episode: Schema.optionalKey(EpisodeInShow),
    /**
     * The Mediums that were played, the current one first and the others Parked. Music is missing if it
     * was played before all of them.
     */
    latest: Schema.Array(Schema.Literals(mediums)),
  }),
);
const SPEEDS = { area: "places", key: "shows/speeds" } as const;
const SpeedsRecord = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ ...Owner, showId: Schema.String, speed: Schema.Finite })),
);
/** Whether the next Episode of a Show plays by itself, for those where that was changed. */
const AUTO_PLAY = { area: "places", key: "shows/auto-play" } as const;
const AutoPlayRecord = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ ...Owner, showId: Schema.String, on: Schema.Boolean })),
);

type OwnedPlace = (typeof PlacesRecord.Type)[number];
type LastSpoken = typeof LastRecord.Type;
type ShowSpeed = (typeof SpeedsRecord.Type)[number];
type ShowAutoPlay = (typeof AutoPlayRecord.Type)[number];

export const isSameItem = (one: SpokenItem, other: SpokenItem) =>
  one.kind === other.kind && one.id === other.id;
const withPlace = (places: ReadonlyArray<OwnedPlace>, place: OwnedPlace) => [
  place,
  ...places.filter((other) => !isSameItem(other.item, place.item) || !isSameAccount(other, place)),
];
const withShow = <Kept extends ShowSpeed | ShowAutoPlay>(
  shows: ReadonlyArray<Kept>,
  show: Kept,
) => [
  show,
  ...shows.filter((other) => other.showId !== show.showId || !isSameAccount(other, show)),
];

const withFirst = (medium: Medium, latest: ReadonlyArray<Medium> = []) => [
  medium,
  ...latest.filter((other) => other !== medium),
];

/**
 * Saves where the listener is in each Book and Episode, which one is current, which are Parked, how fast
 * each Show plays and whether its next Episode plays by itself, and finds them again.
 */
export const openSpokenPlaces = Effect.fnUntraced(function* (device: StorageService) {
  const storage = yield* openStoredData().pipe(
    Effect.provideService(Storage, device),
    Effect.orElseSucceed(() => noStorage),
  );
  const turn = yield* Semaphore.make(1);
  /** Of every account. */
  let places: ReadonlyArray<OwnedPlace> = [];
  let savedPlaces = places;
  let last: LastSpoken | undefined;
  let savedLast = last;
  let speeds: ReadonlyArray<ShowSpeed> = [];
  let savedSpeeds = speeds;
  let autoPlay: ReadonlyArray<ShowAutoPlay> = [];
  let savedAutoPlay = autoPlay;
  let isRead = false;

  const readPlaces = Effect.gen(function* () {
    const stored = yield* storage.read(PLACES);
    const found = Schema.decodeUnknownOption(PlacesRecord)(stored);
    const storedSpeeds = yield* storage.read(SPEEDS);
    const foundSpeeds = Schema.decodeUnknownOption(SpeedsRecord)(storedSpeeds);
    if (storedSpeeds !== undefined && Option.isNone(foundSpeeds))
      yield* logProblem("show-speeds.read", { error: new StorageFailure({ reason: "damaged" }) });
    const storedAutoPlay = yield* storage.read(AUTO_PLAY);
    const foundAutoPlay = Schema.decodeUnknownOption(AutoPlayRecord)(storedAutoPlay);
    if (storedAutoPlay !== undefined && Option.isNone(foundAutoPlay))
      yield* logProblem("show-auto-play.read", {
        error: new StorageFailure({ reason: "damaged" }),
      });
    savedPlaces = Option.getOrElse(found, () => []);
    // Usually there are none yet. After a failed read, there can be newer ones.
    places = places.reduce(withPlace, savedPlaces);
    savedSpeeds = Option.getOrElse(foundSpeeds, () => []);
    speeds = speeds.reduce(withShow, savedSpeeds);
    savedAutoPlay = Option.getOrElse(foundAutoPlay, () => []);
    autoPlay = autoPlay.reduce(withShow, savedAutoPlay);
    isRead = true;
    return stored === undefined || Option.isSome(found);
  });

  const write = Effect.suspend(() => {
    const [saving, savingLast, savingSpeeds] = [places, last, speeds];
    const savingAutoPlay = autoPlay;
    const changes = [
      ...(saving === savedPlaces ? [] : [{ ...PLACES, value: JSON.stringify(saving) }]),
      ...(savingLast === savedLast ? [] : [{ ...LAST, value: JSON.stringify(savingLast) }]),
      ...(savingSpeeds === savedSpeeds ? [] : [{ ...SPEEDS, value: JSON.stringify(savingSpeeds) }]),
      ...(savingAutoPlay === savedAutoPlay
        ? []
        : [{ ...AUTO_PLAY, value: JSON.stringify(savingAutoPlay) }]),
    ];
    if (changes.length === 0) return Effect.void;
    return storage.write(changes).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          savedPlaces = saving;
          savedLast = savingLast;
          savedSpeeds = savingSpeeds;
          savedAutoPlay = savingAutoPlay;
        }),
      ),
    );
  });

  /** The last Book or the last Episode of this account, also while something else is current. */
  const lastOf = (owner: SourceDetails, medium: "audiobook" | "podcast"): Spoken | undefined => {
    if (!last || !isSameAccount(last, owner)) return undefined;
    return medium === "audiobook" ? last.book : last.episode;
  };

  return {
    /** Reads what was kept, whoever it belongs to. Says whether it was in order. */
    read: Effect.gen(function* () {
      const isInOrder = yield* Effect.catch(readPlaces, (error) =>
        Effect.as(logProblem("spoken-places.read", { error }), true),
      );
      const found = Schema.decodeUnknownOption(LastRecord)(
        Option.getOrUndefined(yield* Effect.option(storage.read(LAST))),
      );
      if (Option.isSome(found)) savedLast = last = found.value;
      return isInOrder;
    }),
    /** What was played last, if it was a Book or an Episode of this account. */
    current: (owner: SourceDetails): Spoken | undefined => {
      const [medium = "music"] = last?.latest ?? [];
      return medium === "music" ? undefined : lastOf(owner, medium);
    },
    last: lastOf,
    /** The Mediums as they were played, the latest first. Music can belong to another account. */
    latest: (): ReadonlyArray<Medium> => last?.latest ?? [],
    /** The one that was current is Parked, unless this takes its place. */
    setCurrent: ({ address, username }: SourceDetails, spoken: Spoken) => {
      const medium = mediumOf(spoken);
      const played = isEpisode(spoken) ? { episode: spoken } : { book: spoken };
      const same = last && isSameAccount(last, { address, username }) ? last : undefined;
      if (same?.latest[0] === medium && (same.book === spoken || same.episode === spoken)) return;
      last = { ...same, address, username, ...played, latest: withFirst(medium, last?.latest) };
    },
    /** Parks the Book or the Episode that is current, because music is played. */
    leaveCurrent: () => {
      if (last) last = { ...last, latest: withFirst("music", last.latest) };
    },
    /** What was played last of a Medium is no longer that. Its Place stays. */
    forgetLast: (owner: SourceDetails, medium: "audiobook" | "podcast") => {
      if (!last || !isSameAccount(last, owner)) return;
      const { book, episode, latest, ...account } = last;
      last = {
        ...account,
        ...(medium === "podcast" && book && { book }),
        ...(medium === "audiobook" && episode && { episode }),
        latest: latest.filter((one) => one !== medium),
      };
    },
    /** The Queue no longer comes before what was played earlier, because its account was removed. */
    forgetMusic: () => {
      if (last?.latest.includes("music"))
        last = { ...last, latest: last.latest.filter((one) => one !== "music") };
    },
    /** Lets go of everything, because the account was removed from this device. */
    forget: () => {
      savedPlaces = places = [];
      savedLast = last = undefined;
      savedSpeeds = speeds = [];
      savedAutoPlay = autoPlay = [];
    },
    get: (owner: SourceDetails, item: SpokenItem): SpokenPlace | undefined =>
      places.find((place) => isSameItem(place.item, item) && isSameAccount(place, owner)),
    /** Those of one kind, by the ID of the Book or the Episode. */
    of: (owner: SourceDetails, kind: SpokenItem["kind"]): ReadonlyMap<string, SpokenPlace> =>
      new Map(
        places
          .filter((place) => place.item.kind === kind && isSameAccount(place, owner))
          .map((place) => [place.item.id, place]),
      ),
    ofAccount: (owner: SourceDetails): ReadonlyArray<SpokenPlace> =>
      places.filter((place) => isSameAccount(place, owner)),
    unsent: (owner: SourceDetails): ReadonlyArray<SpokenPlace> =>
      places.filter(
        (place) =>
          (place.pending !== undefined || isUnsentDismissal(place)) && isSameAccount(place, owner),
      ),
    waiting: (owner: SourceDetails) => {
      let positions = 0;
      let dismissals = 0;
      for (const place of places) {
        if (!isSameAccount(place, owner)) continue;
        if (place.pending !== undefined) positions += 1;
        if (isUnsentDismissal(place)) dismissals += 1;
      }
      return { positions, dismissals };
    },
    put: ({ address, username }: SourceDetails, place: SpokenPlace) => {
      places = withPlace(places, { address, username, ...place });
    },
    /** How fast each Show plays that has a speed of its own, by its ID. */
    speeds: (owner: SourceDetails): ReadonlyMap<string, number> =>
      new Map(
        speeds
          .filter((one) => isSameAccount(one, owner))
          .map(({ showId, speed }) => [showId, speed]),
      ),
    putSpeed: ({ address, username }: SourceDetails, showId: string, speed: number) => {
      speeds = withShow(speeds, { address, username, showId, speed });
    },
    /** The Shows whose next Episode doesn't play by itself, by their IDs. */
    showsWithoutAutoPlay: (owner: SourceDetails): ReadonlySet<string> =>
      new Set(
        autoPlay.filter((one) => !one.on && isSameAccount(one, owner)).map(({ showId }) => showId),
      ),
    putAutoPlay: ({ address, username }: SourceDetails, showId: string, on: boolean) => {
      autoPlay = withShow(autoPlay, { address, username, showId, on });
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

/** Nothing is over by its Place while nobody knows how long it is. */
export const isAtEnd = (durationSeconds: number, positionSeconds: number) =>
  durationSeconds > 0 && positionSeconds >= durationSeconds;

/** Whether the server has this Place. */
export const hasPlace = (
  progress: Progress | undefined,
  place: Pick<SpokenPlace, "positionSeconds" | "finished"> | undefined,
) =>
  progress !== undefined &&
  place !== undefined &&
  progress.finished === place.finished &&
  (place.finished || Math.abs(progress.positionSeconds - place.positionSeconds) < 0.01);

/** Whether the server's progress has only been Dismissed since it had this Place. */
export const isOnlyDismissed = (
  progress: Progress | undefined,
  serverPlace: SpokenPlace["serverPlace"],
) => progress?.dismissed === true && hasPlace(progress, serverPlace);

export const isUnsentDismissal = ({ dismissed }: Pick<SpokenPlace, "dismissed">) =>
  dismissed !== undefined && dismissed.serverTime === undefined;

/** Whether the server has something later than this device had seen when it did something at that time. */
const isLaterThan = (
  { updatedAt }: Progress,
  { serverTime }: SpokenPlace,
  at: number,
  clockAhead = 0,
) => updatedAt > (serverTime ?? -Infinity) && updatedAt - clockAhead > at;

/** Whether the server says that it was finished otherwise than by what this device told it. */
export const isFinishedElsewhere = (
  place: SpokenPlace | undefined,
  progress: Progress | undefined,
) =>
  !place?.finished ||
  (progress !== undefined && !place.pending && isLaterThan(progress, place, -Infinity));

/** Whether resuming it is no longer offered. Playing it, on any device, brings it back. */
export function isDismissed(
  place: SpokenPlace | undefined,
  progress: Progress | undefined,
  clockAhead?: number,
) {
  if (place?.dismissed) {
    const { at, serverTime } = place.dismissed;
    if (!progress) return true;
    const hasLater =
      serverTime === undefined
        ? isLaterThan(progress, place, at, clockAhead)
        : progress.updatedAt > serverTime;
    return hasLater ? progress.dismissed : true;
  }
  if (!progress?.dismissed) return false;
  if (place?.pending) return isLaterThan(progress, place, place.leftAt, clockAhead);
  return progress.updatedAt >= (place?.serverTime ?? -Infinity);
}

/** Where a Book or an Episode goes on, by what the device and the server know about it. */
export function whereItGoesOn(
  { durationSeconds }: Pick<Spoken, "durationSeconds">,
  place: SpokenPlace | undefined,
  progress: Progress | undefined,
  /** How far the server's clock is ahead of this device's, where that is known. */
  clockAhead?: number,
) {
  const unsettled = place?.unsettled;
  const { serverTime, placeTime } = place?.dismissed ?? {};
  /** The Place is as old as it was before this device Dismissed it. */
  const listened =
    progress && placeTime !== undefined && progress.updatedAt === serverTime
      ? { ...progress, updatedAt: placeTime }
      : progress;
  // Only what the server hadn't said before can be newer, however wrong its clock is. If it had all that was
  // heard here, that is enough. Otherwise the clocks have to say which came later.
  const isAllSent = place?.serverTime !== undefined && !place.pending;
  const isLater =
    listened !== undefined &&
    (!place ||
      (isLaterThan(
        listened,
        place,
        listened.finished || isAllSent ? -Infinity : place.leftAt,
        clockAhead,
      ) &&
        !isOnlyDismissed(listened, place.serverPlace)));
  const isElsewhere = unsettled !== undefined || isLater;
  const { positionSeconds = 0, finished = false } =
    unsettled ?? (isElsewhere ? progress : place) ?? {};
  const isOver =
    finished || ((isElsewhere || !place?.slept) && isAtEnd(durationSeconds, positionSeconds));
  return {
    positionSeconds: isOver ? 0 : Math.max(0, positionSeconds),
    isElsewhere,
    finished: isOver,
  };
}

/** Whether it was begun on any device and not finished, so that playing it resumes it. */
export const isBegun = (...known: Parameters<typeof whereItGoesOn>) =>
  whereItGoesOn(...known).positionSeconds > 0;

/** Whether the latest known Place marks it as finished. */
export const isFinished = (...known: Parameters<typeof whereItGoesOn>) =>
  whereItGoesOn(...known).finished;

/** How much of it was heard, for the lists of what is unfinished. */
export function howFar(...known: Parameters<typeof whereItGoesOn>) {
  const [{ durationSeconds }, place, progress] = known;
  const { positionSeconds, finished, isElsewhere } = whereItGoesOn(...known);
  return {
    finished,
    begun: positionSeconds > 0,
    /** From 0 to 1. */
    share: durationSeconds > 0 ? positionSeconds / durationSeconds : 0,
    secondsLeft: Math.max(0, durationSeconds - positionSeconds),
    dismissed: isDismissed(place, progress),
    lastHeardAt: isElsewhere ? progress?.updatedAt : place?.leftAt,
  };
}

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
