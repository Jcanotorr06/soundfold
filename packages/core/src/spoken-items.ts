import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type { RunningBooksLibrary, RunningShowsLibrary } from "./books-and-shows-library.ts";
import type { PlaybackItem, SkipLengths } from "./player.ts";
import type { Book } from "./sources.ts";
import type { EpisodeInShow } from "./spoken-places.ts";

/** How the listener wants to hear it. */
type HowToPlay = { readonly speed: number; readonly skips?: SkipLengths };

const coverOf = ({ covers }: Pick<RunningBooksLibrary, "covers">, coverId: string | undefined) =>
  coverId === undefined
    ? Effect.succeed({})
    : covers.load(coverId).pipe(
        Effect.map((address) => ({ cover: Redacted.make(address) })),
        Effect.orElseSucceed(() => ({})),
      );

export const toBookItem = (
  book: Book,
  settings: HowToPlay,
  /** Where the cover is on this device. */
  cover: Pick<PlaybackItem, "cover">,
): PlaybackItem => ({
  ...settings,
  ...cover,
  ...(book.parts ? { parts: book.parts } : {}),
  id: book.id,
  medium: "audiobook",
  title: book.title,
  secondLine: book.authors.join(", "),
  durationSeconds: book.durationSeconds,
  gainDb: 0,
});

export const episodeCoverId = ({ coverId, show }: EpisodeInShow) => coverId ?? show.coverId;

export const toEpisodeItem = (
  episode: EpisodeInShow,
  settings: HowToPlay,
  /** Where the cover is on this device. */
  cover: Pick<PlaybackItem, "cover">,
): PlaybackItem => ({
  ...settings,
  ...cover,
  id: episode.id,
  showId: episode.showId,
  medium: "podcast",
  title: episode.title,
  secondLine: episode.show.title,
  durationSeconds: episode.durationSeconds,
  gainDb: 0,
});

/** A Book, ready to play as one item. Gives nothing when the library doesn't have it. */
export const bookItem = Effect.fnUntraced(function* (
  library: Pick<RunningBooksLibrary, "book" | "covers">,
  bookId: string,
  settings: HowToPlay,
) {
  const book = library.book(bookId);
  return book && toBookItem(book, settings, yield* coverOf(library, book.coverId));
});

/** An Episode, ready to play. Gives nothing when the library doesn't have it. */
export const episodeItem = Effect.fnUntraced(function* (
  library: Pick<RunningShowsLibrary, "episode" | "covers">,
  episodeId: string,
  settings: HowToPlay,
) {
  const episode = library.episode(episodeId);
  return (
    episode && toEpisodeItem(episode, settings, yield* coverOf(library, episodeCoverId(episode)))
  );
});
