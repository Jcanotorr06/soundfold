import {
  type Album,
  type Book,
  type LibraryName,
  makePretendCovers,
  makeSearch,
  noStorage,
  type Show,
  type SourceStatus,
  startBooksAndShows,
  startMusicLibrary,
  type Track,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { useEffect, useState } from "react";

import { LibrariesContext } from "../library/use-library.ts";
import { useCommand } from "../use-command.ts";
import { SearchScreen } from "./search-screen.tsx";
import { SEARCH_TURN_MILLIS, SearchContext } from "./use-search.ts";

// Measures search over a very large made-up library, at soundfold://library-measurements?list=search.
// It needs no server and leaves the app's own library alone.

const SIZES = {
  tracks: 50_000,
  albums: 4000,
  artists: 1500,
  books: 2000,
  shows: 100,
  episodes: 10_000,
};

/** The same numbers every time, so that two builds can be compared. */
function makeDice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * sides);
  };
}

const consonants = "bdgklmnrstv";
const vowels = "aeioé";

/** Names of one to five words, of which some are in many names and most in few, as in real libraries. */
function makeNamer(seed: number) {
  const roll = makeDice(seed);
  const syllable = () => `${consonants[roll(consonants.length)]}${vowels[roll(vowels.length)]}`;
  const words = Array.from({ length: 12_000 }, () =>
    Array.from({ length: 2 + roll(3) }, syllable).join(""),
  );
  return () =>
    Array.from({ length: 1 + roll(5) }, () => words[roll(1 + roll(words.length))]).join(" ");
}

const some = <Item,>(count: number, make: (index: number) => Item) =>
  Array.from({ length: count }, (_, index) => make(index));

function makeUpLibrary() {
  const name = makeNamer(1);
  const artists = some(SIZES.artists, (index): LibraryName => ({
    id: `artist-${index}`,
    title: name(),
  }));
  const by = (index: number) => {
    const { id, title } = artists[index % artists.length] ?? { id: "", title: "" };
    return { artist: title, artistIds: [id] };
  };
  const albums = some(SIZES.albums, (index): Album => ({
    id: `album-${index}`,
    title: name(),
    ...by(index),
    genres: [`${index % 40}`],
  }));
  const tracks = some(SIZES.tracks, (index): Track => ({
    id: `track-${index}`,
    title: name(),
    albumId: `album-${index % SIZES.albums}`,
    ...by(index % SIZES.albums),
    durationSeconds: 200,
  }));
  const books = some(SIZES.books, (index): Book => ({
    id: `book-${index}`,
    title: name(),
    authors: [by(index).artist],
    narrators: [by(index + 1).artist],
    series: [],
    durationSeconds: 36_000,
    chapters: [],
    updatedAt: 1,
  }));
  const shows = some(SIZES.shows, (index): Show => {
    const id = `show-${index}`;
    const each = SIZES.episodes / SIZES.shows;
    return {
      id,
      title: name(),
      episodes: some(each, (at) => ({
        id: `${id}-${at}`,
        showId: id,
        title: name(),
        durationSeconds: 1800,
      })),
      episodeCount: each,
      updatedAt: 1,
    };
  });
  return { albums, tracks, artists, books, shows };
}

/** The real libraries and the real search, over servers that answer at once. */
export const openMadeUp = Effect.gen(function* () {
  const { albums, tracks, artists, books, shows } = makeUpLibrary();
  const status: SourceStatus = {
    source: { address: "https://made-up.example", username: "made-up" },
    storageUnavailable: false,
  };
  const signedIn = { getState: () => status, subscribe: () => () => {} };
  const device = { storage: noStorage, openCovers: () => makePretendCovers };
  const nowhere = { resolveCover: () => Effect.never };
  const music = yield* startMusicLibrary(
    {
      ...nowhere,
      readScan: Effect.succeed({ finishedAt: 1, trackCount: tracks.length }),
      readLibrary: Stream.make({ albums, tracks, artists, unreadable: [] }),
    },
    signedIn,
    device,
  );
  const part = { unchanged: [], unreadable: [], share: 1 };
  const spoken = yield* startBooksAndShows(
    {
      ...nowhere,
      readBooks: () => Stream.make({ ...part, books, authors: [], series: [], collections: [] }),
      readShows: () => Stream.make({ ...part, shows }),
      readEpisodeNotes: () => Effect.undefined,
      readAllProgress: Effect.succeed({ items: [], unreadable: [] }),
    },
    signedIn,
    device,
  );
  const libraries = { music, ...spoken };
  const search = yield* makeSearch(
    libraries,
    { music: signedIn, spoken: signedIn },
    SEARCH_TURN_MILLIS,
  );
  return { libraries, search, words: tracks[4321]?.title ?? "" };
});
type MadeUp = Effect.Success<typeof openMadeUp>;

/** Ends once the condition holds. */
const until = (
  { state }: { readonly state: { readonly subscribe: (check: () => void) => () => void } },
  isSo: () => boolean,
) =>
  new Promise<void>((resolve) => {
    const stop = state.subscribe(check);
    function check() {
      if (!isSo()) return;
      stop();
      resolve();
    }
    check();
  });

export const untilWhole = ({ music, books, shows }: MadeUp["libraries"]) =>
  Promise.all(
    [music, books, shows].map((library) =>
      until(library, () => library.state.getState().status === "whole"),
    ),
  );

/** Types a name letter by letter. Between two timers the app can draw and handle touches. */
async function typeAndTime({ search, words }: MadeUp, find: (words: string) => Promise<unknown>) {
  let [last, longest] = [performance.now(), 0];
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 1);
  const times: Array<number> = [];
  const held: Array<number> = [];
  for (let end = 1; end <= words.length; end += 1) {
    longest = 0;
    const start = performance.now();
    // oxlint-disable-next-line eslint/no-await-in-loop -- A listener types one letter after another.
    await find(words.slice(0, end));
    // oxlint-disable-next-line eslint/no-await-in-loop -- The next letter would interrupt this one.
    await until(search, () => !search.state.getState().isLooking);
    times.push(Math.round(performance.now() - start));
    held.push(Math.round(longest));
  }
  clearInterval(timer);
  const [first = 0, ...later] = times;
  const [firstHeld = 0, ...laterHeld] = held;
  return {
    letters: words.length,
    /** With the index, which is made for the first letter. */
    firstLetterMs: first,
    firstLetterHeldMs: firstHeld,
    laterLettersMs: later,
    laterLettersHeldMs: Math.max(...laterHeld),
    found: search.state.getState().results.length,
  };
}

export function SearchMeasurementsScreen() {
  const run = useCommand();
  const [madeUp, setMadeUp] = useState<MadeUp>();
  useEffect(() => {
    const measure = Effect.gen(function* () {
      const opened = yield* openMadeUp;
      const measured = yield* Effect.promise(async () => {
        await untilWhole(opened.libraries);
        return typeAndTime(opened, (words) => run(opened.search.find(words)));
      });
      yield* Effect.logInfo(`search-measurements ${JSON.stringify({ ...SIZES, ...measured })}`);
      setMadeUp(opened);
      // The libraries stay open as long as the screen.
      return yield* Effect.never;
    });
    const left = new AbortController();
    run(Effect.scoped(measure), left.signal).catch((defect: unknown) => {
      // Leaving the screen interrupts it, which is no failure.
      if (!left.signal.aborted) throw defect;
    });
    return () => left.abort();
  }, [run]);
  if (!madeUp) return null;
  // The same screen, to type in while measuring frames.
  return (
    <LibrariesContext.Provider value={madeUp.libraries}>
      <SearchContext.Provider value={madeUp.search}>
        <SearchScreen />
      </SearchContext.Provider>
    </LibrariesContext.Provider>
  );
}
