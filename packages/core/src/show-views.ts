import { episodeIdOf, type KeptProgress, progressId } from "./book-views.ts";
import { makeMemo } from "./groups.ts";
import type { makeKeptItems } from "./kept-items.ts";
import {
  type EpisodeOrder,
  later,
  type LibraryOrder,
  sortByName,
  sortEpisodes,
  sortItems,
} from "./sorting.ts";
import type { Episode, LibraryName, Show } from "./sources.ts";
import { type EpisodeInShow, howFar, type SpokenPlace } from "./spoken-places.ts";

const HOUR = 3_600_000;
/** An Episode is new for 30 days after it was published. */
export const NEW_FOR_MILLIS = 30 * 24 * HOUR;

/** An Episode with what a screen shows of its Show, and how much of it was heard. */
export type EpisodeOfShow = EpisodeInShow & {
  /** Missing while it wasn't started. */
  readonly heard?: {
    readonly finished: boolean;
    /** From 0 to 1. */
    readonly share: number;
    readonly secondsLeft: number;
    /** On any device. */
    readonly lastHeardAt?: number;
  };
};

type Kept<Item extends { readonly id: string }> = Pick<
  ReturnType<typeof makeKeptItems<Item>>,
  "all" | "get"
>;

/** Whether playing it resumes it. */
export const isEpisodeBegun = ({ heard }: Pick<EpisodeOfShow, "heard">) =>
  heard !== undefined && !heard.finished;

const noEpisodes: ReadonlyArray<EpisodeOfShow> = [];

/**
 * What the screens show of the Shows. Each list is worked out when a screen asks for it, and is the same
 * one until something in it changes, so that screens can compare them.
 */
export function makeShowViews(
  kept: { readonly shows: Kept<Show>; readonly progress: Kept<KeptProgress> },
  /** Up to an hour ago. */
  now: () => number,
  /** Whether it is in a library that this device doesn't list. Its own page still shows it. */
  isHidden: (item: Pick<LibraryName, "libraryId">) => boolean = () => false,
) {
  const shows = () => kept.shows.all().filter((show) => !isHidden(show));
  const lists = makeMemo<LibraryOrder, ReadonlyArray<Show>>();
  const byId = makeMemo<"all", ReadonlyMap<string, Episode>>();
  const shown = makeMemo<string, EpisodeOfShow | undefined>();
  const ofShows = makeMemo<string, ReadonlyArray<EpisodeOfShow>>();
  const others = makeMemo<string, ReadonlyArray<EpisodeOfShow>>();
  const fresh = makeMemo<EpisodeOrder, ReadonlyArray<EpisodeOfShow>>();
  const unfinished = makeMemo<"all", ReadonlyArray<EpisodeOfShow>>();

  /** Where the listener is in each Episode that was played on this device, by its ID. */
  let places: ReadonlyMap<string, SpokenPlace> = new Map();

  const progressOf = (id: string) => kept.progress.get(progressId({ kind: "episode", id }));

  const episodes = () =>
    byId.get(
      "all",
      () =>
        new Map(
          kept.shows.all().flatMap((show) => show.episodes.map((one) => [one.id, one] as const)),
        ),
    );

  const howFarIn = (one: Pick<Episode, "id" | "durationSeconds">) =>
    howFar(one, places.get(one.id), progressOf(one.id));

  function heardOf(one: Episode): EpisodeOfShow["heard"] {
    const { finished, begun, share, secondsLeft, lastHeardAt } = howFarIn(one);
    if (!finished && !begun) return undefined;
    return {
      finished,
      ...(finished ? { share: 1, secondsLeft: 0 } : { share, secondsLeft }),
      ...(lastHeardAt === undefined ? {} : { lastHeardAt }),
    };
  }

  const episode = (id: string) =>
    shown.get(id, () => {
      const found = episodes().get(id);
      const show = found && kept.shows.get(found.showId);
      if (!show) return undefined;
      const heard = heardOf(found);
      const { title, coverId } = show;
      return {
        ...found,
        show: { id: show.id, title, ...(coverId === undefined ? {} : { coverId }) },
        ...(heard ? { heard } : {}),
      };
    });
  const withShows = (found: ReadonlyArray<Pick<Episode, "id">>) =>
    found.flatMap(({ id }) => episode(id) ?? []);

  const episodesOf = (showId: string, unfinishedOnly = false): ReadonlyArray<EpisodeOfShow> =>
    ofShows.get(`${showId} ${unfinishedOnly}`, () =>
      unfinishedOnly
        ? episodesOf(showId).filter(({ heard }) => heard?.finished !== true)
        : withShows(sortEpisodes(sortByName(kept.shows.get(showId)?.episodes ?? []), "published")),
    );

  return {
    shows: (order: LibraryOrder) =>
      lists.get(order, () => {
        const played = new Map<string, number>();
        for (const show of shows()) {
          const last = show.episodes.reduce<number | undefined>(
            (latest, { id }) => later(latest, progressOf(id)?.updatedAt),
            undefined,
          );
          if (last !== undefined) played.set(show.id, last);
        }
        return sortItems(sortByName(shows()), order, played);
      }),
    show: kept.shows.get,
    /** The Episodes of a Show, the newest first. "Unfinished only" keeps those that weren't started. */
    episodesOf,
    episode,
    /** The other Episodes of its Show, the newest first. */
    othersThan: ({ id, showId }: Pick<Episode, "id" | "showId">) =>
      // Its Show is in the key, because the Episode itself can have left these views.
      others.get(`${showId} ${id}`, () => episodesOf(showId).filter((other) => other.id !== id)),
    /** The next newer Episode of the same Show that isn't finished. One without a date isn't known to be newer. */
    nextInShow: ({ showId, publishedAt }: Pick<Episode, "showId" | "publishedAt">) =>
      publishedAt === undefined
        ? undefined
        : episodesOf(showId, true).findLast((one) => (one.publishedAt ?? 0) > publishedAt),
    /** Those published lately that weren't started. One without a date isn't known to be new. */
    newEpisodes: (order: EpisodeOrder) =>
      fresh.get(order, () => {
        const [since, soon] = [now() - NEW_FOR_MILLIS, now() + HOUR];
        const listed = Array.from(episodes().values()).filter(
          (one) =>
            !isHidden(one) &&
            one.publishedAt !== undefined &&
            one.publishedAt >= since &&
            // A feed can have a date that is years away.
            one.publishedAt < soon &&
            heardOf(one) === undefined,
        );
        return withShows(sortEpisodes(sortByName(listed), order));
      }),
    /** What was begun and not Dismissed, the latest first. */
    unfinished: () =>
      unfinished.get("all", () => {
        const known = kept.progress.all().flatMap(({ id }) => episodeIdOf(id) ?? []);
        const listed = Array.from(new Set([...known, ...places.keys()]))
          .flatMap((id) => {
            const one = episodes().get(id);
            if (!one || isHidden(one)) return [];
            const { begun, dismissed, lastHeardAt = 0 } = howFarIn(one);
            return begun && !dismissed ? [{ id, at: lastHeardAt }] : [];
          })
          .sort((one, other) => other.at - one.at);
        return listed.length === 0 ? noEpisodes : withShows(listed);
      }),

    /** Whether it was heard to its end or marked so. The player can keep one that has left its Show. */
    isFinished: (one: Pick<Episode, "id" | "durationSeconds">) => howFarIn(one).finished,

    /** How far the server says an Episode was heard, on any device. */
    progress: progressOf,

    /** Call this when something changes, so that the lists are worked out again. */
    forget: () => {
      for (const memo of [lists, byId, shown, ofShows, others, fresh, unfinished]) memo.forget();
    },
    /**
     * Says where the listener is in each Episode. The one that plays changes every few seconds, so lists
     * of other Shows stay as they are. Gives whether anything changed.
     */
    setPlaces: (next: typeof places) => {
      const showIds = new Map<string, string>();
      for (const [id, place] of [...places, ...next])
        if (places.get(id) !== next.get(id) && place.item.kind === "episode")
          showIds.set(id, place.item.showId);
      places = next;
      if (showIds.size === 0) return false;
      const changed = new Set(showIds.values());
      shown.forget((id) => showIds.has(id));
      ofShows.forget((key) => changed.has(key.slice(0, key.lastIndexOf(" "))));
      others.forget((key) => changed.has(key.slice(0, key.indexOf(" "))));
      fresh.forget();
      unfinished.forget();
      return true;
    },
  };
}
