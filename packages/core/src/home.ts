import type { StoreApi } from "zustand/vanilla";
import { shallow } from "zustand/vanilla/shallow";
import type { UnfinishedBook } from "./book-views.ts";
import type { RunningBooksLibrary, RunningShowsLibrary } from "./books-and-shows-library.ts";
import { currentItem, type ListeningState, parkedItem, shareOf } from "./listening.ts";
import type { PlaylistWithTracks } from "./library-views.ts";
import type { RunningMusicLibrary } from "./music-library.ts";
import type { RecentQueue } from "./music-queue.ts";
import type { EpisodeOfShow } from "./show-views.ts";
import type { SourceStatus } from "./source-connection.ts";
import type { Medium } from "./player.ts";
import type { Album, Book } from "./sources.ts";

/** Something that was begun, and what it takes to go on with it. */
export type PickUpItem = { readonly id: string } & (
  | {
      readonly kind: "queue";
      readonly queue: RecentQueue;
      /** How much of it was heard, from 0 to 1, with every Track counted as if it were as long. */
      readonly share: number;
    }
  | ({ readonly kind: "book" } & UnfinishedBook)
  | { readonly kind: "episode"; readonly episode: EpisodeOfShow }
);

/** Something that a server got lately. */
export type JustAddedItem = { readonly id: string } & (
  | { readonly kind: "album"; readonly album: Album }
  | { readonly kind: "book"; readonly book: Book }
);

/** The Medium of each kind of item that Home mixes. */
export const mediumOfKind = {
  queue: "music",
  album: "music",
  book: "audiobook",
  episode: "podcast",
} as const satisfies Record<PickUpItem["kind"] | JustAddedItem["kind"], Medium>;

/** How many of them Home shows, so also how many a new device gets first. */
export const MOST_ADDED = 20;

const addedAt = (item: JustAddedItem) => (item.kind === "album" ? item.album : item.book).addedAt;

/** When it was last heard, on any device. */
function lastHeardAt(item: PickUpItem) {
  switch (item.kind) {
    case "queue":
      return item.queue.leftAt;
    case "book":
      return item.lastHeardAt;
    case "episode":
      return item.episode.heard?.lastHeardAt;
  }
}

const queueShare = ({ place, track, trackCount }: RecentQueue) =>
  Math.min(1, (place.index + shareOf(place.positionSeconds, track.durationSeconds)) / trackCount);

const none: ReadonlyArray<never> = [];

/**
 * Works a list out again only once a part that it is made of is another one. It stays the same list if that
 * changed nothing in it, as when something plays that isn't in it.
 */
function fromLatest<Parts extends ReadonlyArray<unknown>, Item>(
  work: (...parts: Parts) => ReadonlyArray<Item>,
): (...parts: Parts) => ReadonlyArray<Item> {
  let last: { readonly parts: Parts; readonly list: ReadonlyArray<Item> } | undefined;
  return (...parts) => {
    if (last && parts.every((part, at) => part === last?.parts[at])) return last.list;
    const list = work(...parts);
    const before = last?.list;
    const isSame =
      before?.length === list.length && list.every((item, at) => shallow(item, before[at]));
    last = { parts, list: isSame ? before : list };
    return last.list;
  };
}

type Followed<State> = Pick<StoreApi<State>, "getState" | "subscribe">;

/**
 * What Home shows below the lines of the Mediums. Each list is the same one until something in it
 * changes, so that screens can compare them. docs/screens.md#home
 */
export function makeHome(
  {
    music,
    books,
    shows,
  }: {
    readonly music: Pick<RunningMusicLibrary, "state" | "albums" | "playlists">;
    readonly books: Pick<RunningBooksLibrary, "state" | "books" | "unfinished">;
    readonly shows: Pick<RunningShowsLibrary, "state" | "newEpisodes" | "unfinished">;
  },
  listening: Followed<ListeningState>,
  connections: { readonly music: Followed<SourceStatus>; readonly spoken: Followed<SourceStatus> },
) {
  const mixUnfinished = fromLatest(
    (
      current: ReturnType<typeof currentItem>,
      parked: ListeningState["parked"],
      offers: ListeningState["offers"],
      queues: ListeningState["recentQueues"],
      begunBooks: ReadonlyArray<UnfinishedBook>,
      begunEpisodes: ReadonlyArray<EpisodeOfShow>,
    ): ReadonlyArray<PickUpItem> => {
      // They have lines of their own.
      const onLines = new Set(
        [current, ...[...parked, ...offers].map(parkedItem)].map((item) => item?.id),
      );
      const unfinished: ReadonlyArray<PickUpItem> = [
        ...queues.map((queue) => ({
          kind: "queue" as const,
          id: queue.id,
          queue,
          share: queueShare(queue),
        })),
        ...begunBooks.map((one) => ({ kind: "book" as const, id: one.book.id, ...one })),
        ...begunEpisodes.map((one) => ({ kind: "episode" as const, id: one.id, episode: one })),
      ];
      return unfinished
        .filter(({ id }) => !onLines.has(id))
        .sort((one, other) => (lastHeardAt(other) ?? 0) - (lastHeardAt(one) ?? 0));
    },
  );
  const mixAdded = fromLatest(
    (albums: ReadonlyArray<Album>, newBooks: ReadonlyArray<Book>): ReadonlyArray<JustAddedItem> => {
      const newest: Array<JustAddedItem> = [
        ...albums
          .slice(0, MOST_ADDED)
          .map((album) => ({ kind: "album" as const, id: album.id, album })),
        ...newBooks
          .slice(0, MOST_ADDED)
          .map((book) => ({ kind: "book" as const, id: book.id, book })),
      ];
      return newest
        .sort((one, other) => (addedAt(other) ?? 0) - (addedAt(one) ?? 0))
        .slice(0, MOST_ADDED);
    },
  );
  const ownOf = fromLatest((playlists: ReadonlyArray<PlaylistWithTracks>) =>
    playlists.filter(({ owner }) => owner === undefined),
  );
  const sameEpisodes = fromLatest((episodes: ReadonlyArray<EpisodeOfShow>) => episodes);
  // A library stays in memory after its Source was disconnected.
  const isConnected = (kind: keyof typeof connections) =>
    connections[kind].getState().source !== undefined;
  let pickUpAgain: ReadonlyArray<PickUpItem> = [];

  return {
    /** Calls back when a list may have changed. Gives a way to stop. */
    subscribe: (changed: () => void) => {
      const followed = [music.state, books.state, shows.state, listening];
      const stops = [...followed, connections.music, connections.spoken].map((one) =>
        one.subscribe(changed),
      );
      return () => {
        for (const stop of stops) stop();
      };
    },
    /** Unfinished Books and Episodes from any device, and this device's Recent Queues, the latest first. */
    pickUpAgain: (): ReadonlyArray<PickUpItem> => {
      const state = listening.getState();
      // Until what is current was found, it could seem to be one of these.
      if (state.isLooking) return pickUpAgain;
      const { parked, offers, recentQueues, bookPlaces } = state;
      pickUpAgain = mixUnfinished(
        currentItem(state),
        parked,
        offers,
        isConnected("music") ? recentQueues : none,
        isConnected("spoken") ? books.unfinished(bookPlaces) : none,
        isConnected("spoken") ? shows.unfinished() : none,
      );
      return pickUpAgain;
    },
    /** Those published lately that weren't started, the newest first. */
    newEpisodes: (): ReadonlyArray<EpisodeOfShow> =>
      sameEpisodes(isConnected("spoken") ? shows.newEpisodes("published") : none),
    /** The newest albums and Books together, by when their servers got them. */
    justAdded: () =>
      mixAdded(
        isConnected("music") ? music.albums("recently-added") : none,
        isConnected("spoken") ? books.books("recently-added") : none,
      ),
    /** The listener's own, by name. */
    playlists: () => ownOf(isConnected("music") ? (music.playlists("name") ?? none) : none),
    /** How much of the libraries has arrived, from 0 to 1, while one loads for the first time. */
    loadingShare: () => {
      const loading = [
        ...(isConnected("music") ? [music] : []),
        ...(isConnected("spoken") ? [books, shows] : []),
      ].map(({ state }) => state.getState());
      if (!loading.some(({ status }) => status === "loading")) return undefined;
      const arrived = loading.map(({ status, share }) => (status === "whole" ? 1 : share));
      return arrived.reduce((sum, share) => sum + share, 0) / loading.length;
    },
  };
}

export type RunningHome = ReturnType<typeof makeHome>;
