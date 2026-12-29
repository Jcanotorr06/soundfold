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
import type { Episode, Show } from "./sources.ts";

const HOUR = 3_600_000;
/** An Episode is new for 30 days after it was published. */
const NEW = 30 * 24 * HOUR;

/** An Episode with what a screen shows of its Show, and how much of it was heard. */
export type EpisodeOfShow = Episode & {
  readonly show: Pick<Show, "id" | "title" | "coverId">;
  /** Missing while it wasn't started. */
  readonly heard?: {
    readonly finished: boolean;
    /** From 0 to 1. */
    readonly share: number;
    readonly secondsLeft: number;
  };
};

type Kept<Item extends { readonly id: string }> = Pick<
  ReturnType<typeof makeKeptItems<Item>>,
  "all" | "get"
>;

const noEpisodes: ReadonlyArray<EpisodeOfShow> = [];

/**
 * What the screens show of the Shows. Each list is worked out when a screen asks for it, and is the same
 * one until something in it changes, so that screens can compare them.
 */
export function makeShowViews(
  kept: { readonly shows: Kept<Show>; readonly progress: Kept<KeptProgress> },
  /** Up to an hour ago. */
  now: () => number,
) {
  const lists = makeMemo<LibraryOrder, ReadonlyArray<Show>>();
  const byId = makeMemo<"all", ReadonlyMap<string, Episode>>();
  const shown = makeMemo<string, EpisodeOfShow | undefined>();
  const ofShows = makeMemo<string, ReadonlyArray<EpisodeOfShow>>();
  const others = makeMemo<string, ReadonlyArray<EpisodeOfShow>>();
  const fresh = makeMemo<EpisodeOrder, ReadonlyArray<EpisodeOfShow>>();
  const unfinished = makeMemo<"all", ReadonlyArray<EpisodeOfShow>>();

  const progressOf = (id: string) => kept.progress.get(progressId({ kind: "episode", id }));

  const episodes = () =>
    byId.get(
      "all",
      () =>
        new Map(
          kept.shows.all().flatMap((show) => show.episodes.map((one) => [one.id, one] as const)),
        ),
    );

  function heardOf({ id, durationSeconds }: Episode): EpisodeOfShow["heard"] {
    const progress = progressOf(id);
    if (!progress || (progress.positionSeconds <= 0 && !progress.finished)) return undefined;
    const { finished, positionSeconds } = progress;
    return {
      finished,
      share: durationSeconds > 0 ? Math.min(1, positionSeconds / durationSeconds) : 0,
      secondsLeft: Math.max(0, durationSeconds - positionSeconds),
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
        for (const show of kept.shows.all()) {
          const last = show.episodes.reduce<number | undefined>(
            (latest, { id }) => later(latest, progressOf(id)?.updatedAt),
            undefined,
          );
          if (last !== undefined) played.set(show.id, last);
        }
        return sortItems(sortByName(kept.shows.all()), order, played);
      }),
    show: kept.shows.get,
    /** The Episodes of a Show, the newest first. "Unfinished only" keeps those that weren't started. */
    episodesOf,
    episode,
    /** The other Episodes of its Show, the newest first. */
    othersThan: ({ id, showId }: Pick<Episode, "id" | "showId">) =>
      others.get(id, () => episodesOf(showId).filter((other) => other.id !== id)),
    /** Those published lately that weren't started. One without a date isn't known to be new. */
    newEpisodes: (order: EpisodeOrder) =>
      fresh.get(order, () => {
        const [since, soon] = [now() - NEW, now() + HOUR];
        const listed = Array.from(episodes().values()).filter(
          (one) =>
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
        const begun = kept.progress
          .all()
          .flatMap(({ id: key, dismissed, updatedAt }) => {
            const id = episodeIdOf(key);
            return dismissed || id === undefined ? [] : [{ id, updatedAt }];
          })
          .sort((one, other) => other.updatedAt - one.updatedAt);
        const listed = withShows(begun).filter(({ heard }) => heard && !heard.finished);
        return listed.length === 0 ? noEpisodes : listed;
      }),

    /** Call this when something changes, so that the lists are worked out again. */
    forget: () => {
      for (const memo of [lists, byId, shown, ofShows, others, fresh, unfinished]) memo.forget();
    },
  };
}
