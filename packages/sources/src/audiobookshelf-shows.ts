import type { BooksAndShowsSourceService, Episode, Show } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import {
  type Ask,
  changedItems,
  coverIdOf,
  decode,
  everyLibrary,
  list,
  text,
} from "./audiobookshelf-lists.ts";
import { reader } from "./read-items.ts";

/** A Show as the server lists it, which is only enough to tell whether it changed. */
const ListedShow = Schema.Struct({
  id: Schema.NonEmptyString,
  updatedAt: Schema.Finite,
  media: Schema.Struct({ numEpisodes: Schema.Int }),
});
const RawShow = Schema.Struct({
  id: Schema.NonEmptyString,
  libraryId: Schema.NonEmptyString,
  addedAt: Schema.Finite,
  updatedAt: Schema.Finite,
  media: Schema.Struct({
    coverPath: text,
    metadata: Schema.Struct({
      title: Schema.NonEmptyString,
      titleIgnorePrefix: text,
      author: text,
    }),
    episodes: list,
  }),
});
const RawEpisode = Schema.Struct({
  id: Schema.NonEmptyString,
  title: text,
  publishedAt: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  addedAt: Schema.Finite,
  duration: Schema.Finite,
  audioFile: Schema.Struct({ metadata: Schema.Struct({ filename: Schema.String }) }),
});
const Notes = Schema.Struct({ description: text });

const withoutExtension = (filename: string) => filename.replace(/\.[^.]+$/u, "");

const readListed = reader("listed show", ListedShow, (listed) => listed);
const readRawShows = reader("show", RawShow, (raw) => raw);
const readRawEpisodes = reader("episode", RawEpisode, (raw) => raw);

const toEpisode = (
  show: typeof RawShow.Type,
  { id, title, publishedAt, addedAt, duration, audioFile }: typeof RawEpisode.Type,
): Episode => ({
  id,
  title: title || withoutExtension(audioFile.metadata.filename),
  libraryId: show.libraryId,
  showId: show.id,
  addedAt,
  ...(typeof publishedAt === "number" ? { publishedAt } : {}),
  durationSeconds: duration,
});

/** With the notes of every Episode, a Show can be megabytes, so each is asked for on its own. */
const DETAILED = 1;

/** Reads every library of Shows that the server has as if they were one. */
export const readShows =
  (ask: Ask): BooksAndShowsSourceService["readShows"] =>
  (known) => {
    const toShow = Effect.fnUntraced(function* (raw: typeof RawShow.Type) {
      const { id, libraryId, addedAt, updatedAt, media } = raw;
      const { title, titleIgnorePrefix, author } = media.metadata;
      const { items, unreadable } = yield* readRawEpisodes(media.episodes);
      // One that can't be read now stays as it was.
      const arrived = new Set(items.map((episode) => episode.id));
      // Without an ID, it could be any of those that didn't arrive.
      const isAny = unreadable.includes(undefined);
      const kept = (known(id)?.episodes ?? []).filter(
        (episode) => !arrived.has(episode.id) && (isAny || unreadable.includes(episode.id)),
      );
      const show: Show = {
        id,
        title,
        ...(titleIgnorePrefix ? { sortTitle: titleIgnorePrefix } : {}),
        ...(media.coverPath ? { coverId: coverIdOf("items", id, updatedAt) } : {}),
        libraryId,
        addedAt,
        ...(author ? { author } : {}),
        episodes: [...items.map((episode) => toEpisode(raw, episode)), ...kept],
        episodeCount: media.episodes.length,
        updatedAt,
      };
      return show;
    });

    return everyLibrary(ask, "podcast", (path) =>
      changedItems(ask, path, {
        readListed,
        // A scan can save a Show's date before its new Episodes, so they are counted too.
        isUnchanged: ({ id, updatedAt, media }) => {
          const show = known(id);
          return show?.updatedAt === updatedAt && show.episodeCount === media.numEpisodes;
        },
        readDetails: (raws) =>
          Effect.gen(function* () {
            const { items, unreadable } = yield* readRawShows(raws);
            return { items: yield* Effect.forEach(items, toShow), unreadable };
          }),
        atOnce: DETAILED,
      }).pipe(
        Stream.map(({ items: shows, unchanged, unreadable, share }) => ({
          shows,
          unchanged,
          unreadable,
          share,
        })),
      ),
    );
  };

/** An Episode's notes as its feed gave them, in HTML or not, and nothing where it has none. */
export const readEpisodeNotes =
  (ask: Ask): BooksAndShowsSourceService["readEpisodeNotes"] =>
  ({ id, showId }) =>
    ask(
      "api.podcasts.episode",
      `/api/podcasts/${encodeURIComponent(showId)}/episode/${encodeURIComponent(id)}`,
    ).pipe(
      Effect.flatMap(decode(Notes)),
      Effect.map(({ description }) => (description?.trim() ? description : undefined)),
    );
