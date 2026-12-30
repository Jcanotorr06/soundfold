import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { BookGroup } from "./book-views.ts";
import type { RunningBooksLibrary, RunningShowsLibrary } from "./books-and-shows-library.ts";
import type { AlbumGroup, PlaylistWithTracks } from "./library-views.ts";
import { addTo } from "./groups.ts";
import { mediumOfKind } from "./medium-of-kind.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import { logOperation } from "./observability.ts";
import type { Medium } from "./player.ts";
import { makeNames, searchKey, steps } from "./search-names.ts";
import type { EpisodeOfShow } from "./show-views.ts";
import { compareItemNames, lastPlayed, later } from "./sorting.ts";
import { connectedMediums, type SourceStatus } from "./source-connection.ts";
import type { Album, Book, Episode, Show, Track } from "./sources.ts";

/** Something with a name, and what it is. */
type Found =
  | { readonly kind: "artist" | "genre"; readonly item: AlbumGroup }
  | { readonly kind: "album"; readonly item: Album }
  | { readonly kind: "track"; readonly item: Track }
  | { readonly kind: "playlist"; readonly item: PlaylistWithTracks }
  | { readonly kind: "book"; readonly item: Book }
  | { readonly kind: "author" | "series" | "collection"; readonly item: BookGroup }
  | { readonly kind: "show"; readonly item: Show };

/** One of the things that a search found. */
export type SearchResult = {
  /** Also tells apart items of two kinds that share an ID. */
  readonly id: string;
} & (Found | { readonly kind: "episode"; readonly item: EpisodeOfShow });

/** How many results there are at most. Nobody reads further, and sorting them all would take long. */
const MOST_FOUND = 200;

export type SearchState = {
  /** As the listener typed them. */
  readonly words: string;
  /** The only Medium to look in, or nothing for all of them. It goes with its Source. */
  readonly medium: Medium | undefined;
  /** The best match first. While it looks, these are still those of the search before. */
  readonly results: ReadonlyArray<SearchResult>;
  /** Whether more was found than there are results. */
  readonly hasMore: boolean;
  readonly isLooking: boolean;
  /** Whether more of what it covers is still to arrive on this device. */
  readonly isLoading: boolean;
};

/** What tapping a Track among other results plays: its whole album, from that Track on. */
export function fromItsAlbum(
  music: Pick<RunningMusicLibrary, "album">,
  track: Track,
): readonly [tracks: ReadonlyArray<Track>, index: number] {
  const tracks = music.album(track.albumId)?.tracks ?? [];
  const index = tracks.findIndex(({ id }) => id === track.id);
  // The album may not have arrived yet.
  return index === -1 ? [[track], 0] : [tracks, index];
}

/** Something to find. */
type Entry = {
  /** Its place among the others. */
  readonly at: number;
  readonly found: Found | { readonly kind: "episode"; readonly item: Episode };
  /** The numbers of its own name, and of those of its artist, author, narrator or series. */
  readonly own: number;
  readonly others: ReadonlyArray<number>;
  /** A single Track or Episode, instead of something that holds others. */
  readonly isSingle: boolean;
  /** When it was last played. A favourite that never was has 0, and anything else that never was has -1. */
  readonly recency: number;
};

/** All that can be found. */
interface Index {
  readonly entries: ReadonlyArray<Entry>;
  /** The places of the entries with each name, by its number: as their own, and as that of somebody else. */
  readonly byOwn: ReadonlyMap<number, ReadonlyArray<number>>;
  readonly byOther: ReadonlyMap<number, ReadonlyArray<number>>;
}
const emptyIndex: Index = { entries: [], byOwn: new Map(), byOther: new Map() };

type Followed<State> = Pick<StoreApi<State>, "getState" | "subscribe">;

/** In a browser, work for longer than this holds up the screen, so then it gets a turn. */
const TURN_MILLIS = 6;
/** Few enough to take about a millisecond on a phone. */
const AT_ONCE = 250;
/** While a library arrives, what is new can be found this often. */
const REBUILD_MILLIS = 1000;

/**
 * Lets the screen have its turn. A yield would do in a browser, but React Native handles no touch before
 * it goes on.
 */
const screenTurn = Effect.sleep(1);

/** Gives a function that does some work for each item, and lets the screen have its turns meanwhile. */
const takeTurns = Effect.fnUntraced(function* (turnMillis: number) {
  let startedAt = yield* Clock.currentTimeMillis;
  return Effect.fnUntraced(function* <Item>(
    items: ReadonlyArray<Item>,
    work: (item: Item, at: number) => void,
    /** Fewer if each of them takes long. */
    atOnce = AT_ONCE,
  ) {
    for (let from = 0; from < items.length; from += atOnce) {
      for (const [index, item] of items.slice(from, from + atOnce).entries())
        work(item, from + index);
      if ((yield* Clock.currentTimeMillis) - startedAt < turnMillis) continue;
      yield* screenTurn;
      startedAt = yield* Clock.currentTimeMillis;
    }
  });
});

interface Libraries {
  readonly music: Pick<
    RunningMusicLibrary,
    | "state"
    | "favourites"
    | "everything"
    | "playTimes"
    | "playedGroups"
    | "artists"
    | "artistsOf"
    | "genres"
    | "playlists"
  >;
  readonly books: Pick<
    RunningBooksLibrary,
    "state" | "books" | "progress" | "authors" | "series" | "collections"
  >;
  readonly shows: Pick<RunningShowsLibrary, "state" | "shows" | "progress" | "episode">;
}

/** Notes everything that can be found. It holds what the libraries had when it was made. */
const makeIndex = Effect.fnUntraced(function* (
  { music, books, shows }: Libraries,
  mediums: ReadonlyArray<Medium>,
  names: ReturnType<typeof makeNames>,
  turnMillis: number,
) {
  const inTurns = yield* takeTurns(turnMillis);
  const entries: Array<Entry> = [];
  const byOwn = new Map<number, Array<number>>();
  const byOther = new Map<number, Array<number>>();
  function add(
    found: Entry["found"],
    others: ReadonlyArray<string>,
    playedAt: number | undefined,
    isFavourite = false,
  ) {
    const at = entries.length;
    const own = names.add(found.item.title);
    addTo(byOwn, own, at);
    const otherNames = others.map((name) => names.add(name));
    for (const name of otherNames) addTo(byOther, name, at);
    entries.push({
      at,
      found,
      own,
      others: otherNames,
      isSingle: found.kind === "track" || found.kind === "episode",
      recency: playedAt ?? (isFavourite ? 0 : -1),
    });
  }

  if (mediums.includes("music")) {
    const { albums, tracks } = music.everything();
    const played = music.playTimes();
    const favourites = music.favourites?.state.getState();
    const playedGroups = music.playedGroups();
    /** Also by the name of each one, because "Ann & Ben" is a name of its own. */
    const by = ({ artist, artistIds }: Album | Track) => [
      artist,
      ...(artistIds.length > 1 ? music.artistsOf(artistIds).map(({ title }) => title) : []),
    ];
    yield* inTurns(albums, (item) =>
      add(
        { kind: "album", item },
        by(item),
        lastPlayed(item, played.albums),
        favourites?.albumIds.has(item.id),
      ),
    );
    yield* inTurns(tracks, (item) =>
      add(
        { kind: "track", item },
        by(item),
        lastPlayed(item, played.tracks),
        favourites?.trackIds.has(item.id),
      ),
    );
    // Each of these lists is worked out in one go, if no screen has asked for it yet.
    yield* screenTurn;
    yield* inTurns(music.artists("name"), (item) =>
      add(
        { kind: "artist", item },
        [],
        lastPlayed(item, playedGroups.artists),
        favourites?.artistIds.has(item.id),
      ),
    );
    yield* screenTurn;
    yield* inTurns(music.genres("name"), (item) =>
      add({ kind: "genre", item }, [], lastPlayed(item, playedGroups.genres)),
    );
    yield* inTurns(
      music.playlists("name") ?? [],
      (item) => {
        const playedAt = item.tracks.reduce<number | undefined>(
          (latest, track) => later(latest, lastPlayed(track, played.tracks)),
          undefined,
        );
        add({ kind: "playlist", item }, [], playedAt);
      },
      1,
    );
  }

  if (mediums.includes("audiobook")) {
    yield* screenTurn;
    yield* inTurns(books.books("name"), (item) => {
      const others = [
        ...item.authors,
        ...item.narrators,
        ...item.series.map((series) => series.title),
      ];
      add({ kind: "book", item }, others, books.progress(item.id)?.updatedAt);
    });
    yield* screenTurn;
    for (const kind of ["author", "series", "collection"] as const) {
      const groups = { author: books.authors, series: books.series, collection: books.collections };
      yield* inTurns(groups[kind]("name"), (item) => add({ kind, item }, [], item.playedAt));
    }
  }

  if (mediums.includes("podcast")) {
    yield* screenTurn;
    for (const show of shows.shows("name")) {
      let playedAt: number | undefined;
      yield* inTurns(show.episodes, (item) => {
        const heardAt = shows.progress(item.id)?.updatedAt;
        playedAt = later(playedAt, heardAt);
        add({ kind: "episode", item }, [], heardAt);
      });
      add({ kind: "show", item: show }, show.author === undefined ? [] : [show.author], playedAt);
    }
  }
  return { entries, byOwn, byOther };
});

interface Ranked {
  readonly entry: Entry;
  /** By how well it fits, the best first. */
  readonly rank: number;
}

/** The rules are in docs/library-data.md#search. */
const compareRanked = (one: Ranked, other: Ranked) =>
  one.rank - other.rank ||
  other.entry.recency - one.entry.recency ||
  Number(one.entry.isSingle) - Number(other.entry.isSingle) ||
  compareItemNames(one.entry.found.item, other.entry.found.item) ||
  one.entry.at - other.entry.at;

/** Keeps the best of what it is given, without sorting all of it. */
function makeBest() {
  let best: Array<Ranked> = [];
  let worst: Ranked | undefined;
  let given = 0;
  const cut = () => {
    best = best.sort(compareRanked).slice(0, MOST_FOUND);
  };
  return {
    add(ranked: Ranked) {
      given += 1;
      if (worst && compareRanked(ranked, worst) >= 0) return;
      best.push(ranked);
      if (best.length < 2 * MOST_FOUND) return;
      cut();
      worst = best.at(-1);
    },
    hasEnough: () => given > MOST_FOUND,
    all() {
      cut();
      return { found: best.map(({ entry }) => entry.found), hasMore: given > best.length };
    },
  };
}

/** Finds the entries that fit, the best first. */
const findIn = Effect.fnUntraced(function* (
  { entries, byOwn, byOther }: Index,
  names: ReturnType<typeof makeNames>,
  { words, medium }: Pick<SearchState, "words" | "medium">,
  turnMillis: number,
) {
  const inTurns = yield* takeTurns(turnMillis);
  const compared = names.compareWith(words);
  yield* inTurns(compared.words, compared.compareWord);
  // A word can be in very many names.
  yield* inTurns(compared.fitting, compared.noteNames, 20);
  yield* inTurns(compared.names, compared.rate);

  const best = makeBest();
  const isRanked = new Uint8Array(entries.length);
  /** Each entry has the rank that it gets first. */
  const rankThose = Effect.fnUntraced(function* (
    rank: number,
    named: ReadonlyArray<number>,
    entriesOf: Index["byOwn"],
    fits: (entry: Entry) => boolean = () => true,
  ) {
    const places: Array<number> = [];
    yield* inTurns(named, (name) => {
      for (const at of entriesOf.get(name) ?? []) places.push(at);
    });
    yield* inTurns(places, (at) => {
      const entry = entries[at];
      if (!entry || isRanked[at] === 1 || !fits(entry)) return;
      isRanked[at] = 1;
      if (!medium || mediumOfKind[entry.found.kind] === medium) best.add({ entry, rank });
    });
  });
  for (const step of Object.values(steps)) {
    // Whatever fits less well would come after these.
    if (best.hasEnough()) break;
    // Its own name goes before those of others within each step.
    yield* rankThose(2 * step, compared.rated[step], byOwn);
    yield* rankThose(2 * step + 1, compared.rated[step], byOther);
    if (step < steps.contains) continue;
    const fits = ({ own, others }: Entry) => compared.fitTogether(step, own, others);
    yield* rankThose(2 * step + 1, compared.partly, byOwn, fits);
    yield* rankThose(2 * step + 1, compared.partly, byOther, fits);
  }
  return best.all();
});

const differs = (now: ReadonlyArray<unknown>, before: ReadonlyArray<unknown> | undefined) =>
  now.length !== before?.length || now.some((part, at) => part !== before[at]);

/**
 * One search over all that the connected Sources have, the best match first whatever its Medium. It works
 * in short turns, so that typing stays smooth with a very large library, and starts over with each letter.
 */
export const makeSearch = Effect.fnUntraced(function* (
  libraries: Libraries,
  connections: { readonly music: Followed<SourceStatus>; readonly spoken: Followed<SourceStatus> },
  /** How long it works before the screen gets its turn. */
  turnMillis: number = TURN_MILLIS,
) {
  const { music, books, shows } = libraries;
  const store = createStore<SearchState>(() => ({
    words: "",
    medium: undefined,
    results: [],
    hasMore: false,
    isLooking: false,
    isLoading: false,
  }));
  const wake = yield* Queue.sliding<void>(1);

  const mediums = () =>
    connectedMediums(connections.music.getState().source, connections.spoken.getState().source);
  /** The filter goes with its Source. */
  const chosen = () => mediums().find((medium) => medium === store.getState().medium);
  const isBlank = () => searchKey(store.getState().words) === "";

  const libraryOf = { music, audiobook: books, podcast: shows };
  const isArriving = (medium: Medium) => libraryOf[medium].state.getState().status !== "whole";
  /** Something in it is another one once there is more to find, but not when something was only played. */
  const itemsOf = {
    music: () => [music.everything(), ...(music.playlists("name") ?? [])],
    audiobook: () => books.books("name"),
    podcast: () => shows.shows("name"),
  } satisfies Readonly<Record<Medium, () => ReadonlyArray<unknown>>>;
  /** All that the index is made of. Each is another one once something in it has changed. */
  const partsNow = () => [
    ...mediums(),
    music.everything(),
    music.playTimes(),
    music.favourites?.state.getState(),
    music.playlists("name"),
    books.books("name"),
    shows.shows("name"),
  ];

  let names = makeNames();
  let index = emptyIndex;
  let parts: ReadonlyArray<unknown> = [];
  let noted: ReadonlyMap<Medium, ReadonlyArray<unknown>> = new Map();
  let madeAt = Number.NEGATIVE_INFINITY;
  /** Until a search screen opens, nothing is noted. */
  let isNeeded = false;
  /** Whether what was played since can change the order. While the listener types, it stays as it is. */
  let mayReorder = false;

  const isOld = () => differs(partsNow(), parts);
  const hasNews = (medium: Medium) => differs(itemsOf[medium](), noted.get(medium));
  /** Without words, it is enough to be ready once everything has arrived. */
  const isBehind = () =>
    isNeeded &&
    !(isBlank() && mediums().some(isArriving)) &&
    (mediums().length !== noted.size || mediums().some(hasNews));
  /** Whether this holds for a Medium that is looked in. */
  const someAsked = (holds: (medium: Medium) => boolean) => {
    const only = chosen();
    return only ? holds(only) : mediums().some(holds);
  };

  const toResult = (found: Entry["found"]): ReadonlyArray<SearchResult> => {
    const id = `${found.kind}/${found.item.id}`;
    if (found.kind !== "episode") return [{ ...found, id }];
    const episode = shows.episode(found.item.id);
    return episode ? [{ kind: "episode", item: episode, id }] : [];
  };

  const makeAnew = Effect.gen(function* () {
    mayReorder = false;
    const latest = {
      parts: partsNow(),
      noted: new Map(mediums().map((medium) => [medium, itemsOf[medium]()])),
    };
    // The names of a Source go with it.
    if (Array.from(noted.keys()).some((medium) => !latest.noted.has(medium))) names = makeNames();
    index = yield* makeIndex(libraries, Array.from(latest.noted.keys()), names, turnMillis);
    ({ parts, noted } = latest);
    madeAt = yield* Clock.currentTimeMillis;
  });
  // Neither this nor `find` writes to the log, because it happens for every letter.
  const look = Effect.gen(function* () {
    const { words } = store.getState();
    const { found, hasMore } = yield* findIn(index, names, { words, medium: chosen() }, turnMillis);
    store.setState({
      results: found.flatMap(toResult),
      hasMore,
      isLooking: false,
      isLoading: someAsked(isArriving) || someAsked(hasNews),
    });
  });

  /** Ends once something else is asked for, or there is more to find. */
  const interruption = Effect.andThen(Queue.take(wake), Queue.offer(wake, undefined));
  yield* Effect.gen(function* () {
    while (true) {
      yield* Queue.take(wake);
      const untilDue = madeAt + REBUILD_MILLIS - (yield* Clock.currentTimeMillis);
      // Also without words, to be ready for the first letter. Letters that are typed meanwhile wait for it.
      // Otherwise a quick typist would never get an answer.
      if (untilDue <= 0 && (isBehind() || (mayReorder && isOld())))
        yield* logOperation("command.search.read-libraries", makeAnew);
      if (!isBlank()) yield* Effect.raceFirst(look, interruption);
      if (untilDue > 0 && isBehind())
        yield* Effect.timeoutOrElse(interruption, {
          duration: untilDue,
          orElse: () => Queue.offer(wake, undefined),
        });
    }
  }).pipe(Effect.forkScoped);

  function changed() {
    if (!isNeeded) return;
    const { medium, isLoading } = store.getState();
    const now = {
      medium: chosen(),
      // What arrived last still has to be looked through.
      isLoading: someAsked(isArriving) || (isLoading && !isBlank() && someAsked(hasNews)),
    };
    if (now.medium !== medium || now.isLoading !== isLoading) store.setState(now);
    if (isBehind()) Queue.offerUnsafe(wake, undefined);
  }
  const followed = [music.state, books.state, shows.state, connections.music, connections.spoken];
  yield* Effect.acquireRelease(
    Effect.sync(() => followed.map((one) => one.subscribe(changed))),
    (stops) =>
      Effect.sync(() => {
        for (const stop of stops) stop();
      }),
  );

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /**
     * Looks for these words from now on, also in what is still to arrive. The state has what it finds. Call
     * it when a search screen opens too, with the words that are there, so that the first letter needn't
     * wait for the names to be noted.
     */
    find: (words: string, medium?: Medium) =>
      Effect.suspend(() => {
        isNeeded = true;
        const isSame = words === store.getState().words;
        store.setState({ words, medium });
        const isLooking = !isBlank();
        mayReorder ||= isSame || !isLooking;
        store.setState({
          isLooking,
          medium: chosen(),
          isLoading: someAsked(isArriving),
          ...(isLooking ? {} : { results: [], hasMore: false }),
        });
        return Effect.asVoid(Queue.offer(wake, undefined));
      }),
  };
});

export type RunningSearch = Effect.Success<ReturnType<typeof makeSearch>>;
