import * as Effect from "effect/Effect";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";

import { Text } from "../components/text.tsx";
import { openMadeUp, untilWhole } from "../search/search-measurements.tsx";
import { useCommand } from "../use-command.ts";

// Measures the Downloaded filter over a very large made-up library, at
// soundfold://library-measurements?list=downloaded. It needs no server, and Downloads nothing.

/** One in so many is Downloaded: 5,000 Tracks, 200 Books and 1,000 Episodes. */
const ONE_IN = 10;

const someOf = (items: ReadonlyArray<{ readonly id: string }>) =>
  new Set(items.filter((_, index) => index % ONE_IN === 0).map(({ id }) => id));

function timed(work: () => unknown) {
  const start = performance.now();
  work();
  return Math.round(performance.now() - start);
}

const measure = Effect.gen(function* () {
  const { libraries } = yield* openMadeUp;
  const { music, books, shows } = libraries;
  yield* Effect.promise(() => untilWhole(libraries));
  const ids = {
    track: someOf(music.tracks("name")),
    book: someOf(books.books("name")),
    episode: someOf(shows.shows("name").flatMap(({ episodes }) => episodes)),
  };
  const tell = new Set<() => void>();
  const downloads = {
    downloadedIds: (kind: keyof typeof ids) => ids[kind],
    subscribe: (changed: () => void) => {
      tell.add(changed);
      return () => tell.delete(changed);
    },
  };
  const only = {
    music: yield* music.onlyDownloaded(downloads),
    books: yield* books.onlyDownloaded(downloads),
    shows: yield* shows.onlyDownloaded(downloads),
  };
  const first = {
    albumsMs: timed(() => only.music.albums("name")),
    tracksMs: timed(() => only.music.tracks("name")),
    artistsMs: timed(() => only.music.artists("name")),
    genresMs: timed(() => only.music.genres("name")),
    booksMs: timed(() => only.books.books("name")),
    authorsMs: timed(() => only.books.authors("name")),
    showsMs: timed(() => only.shows.shows("name")),
    newEpisodesMs: timed(() => only.shows.newEpisodes("published")),
  };
  const second = {
    albumsAgainMs: timed(() => only.music.albums("name")),
    // One more has arrived while the albums are shown.
    albumsAfterAnotherMs: timed(() => {
      ids.track = new Set([...ids.track, "track-1"]);
      for (const changed of tell) changed();
      return only.music.albums("name");
    }),
  };
  return {
    downloaded: { tracks: ids.track.size, books: ids.book.size, episodes: ids.episode.size },
    ...first,
    ...second,
  };
}).pipe(Effect.scoped);

export function DownloadedMeasurementsScreen() {
  const run = useCommand();
  const [results, setResults] = useState("");
  useEffect(() => {
    void run(
      Effect.gen(function* () {
        const measured = JSON.stringify(yield* measure, undefined, 2);
        setResults(measured);
        yield* Effect.logInfo(`downloaded-measurements ${measured}`);
      }),
    );
  }, [run]);
  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="p-gutter pt-safe">
      <Text className="text-body text-foreground">{results}</Text>
    </ScrollView>
  );
}
