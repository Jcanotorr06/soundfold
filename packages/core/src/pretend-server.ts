import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";
import { logOperation } from "./observability.ts";
import type { PlaybackMedia } from "./player.ts";
import {
  SourceFailure,
  type Album,
  type Book,
  type Bookmark,
  type BooksAndShowsSourceService,
  type Favourite,
  type MusicSourceService,
  type Progress,
  type NowPlaying,
  type SaveSourceSession,
  type SharedQueue,
  type Show,
  type SourceEffect,
  type SourceSignIn,
  type SpokenItem,
  type Track,
  type UpNextEpisode,
} from "./sources.ts";
import { applyUpNextEdit } from "./up-next-order.ts";

const fixtureTracks: ReadonlyArray<Track> = [
  {
    id: "first",
    title: "First Track",
    albumId: "album",
    artist: "Fixture Artist",
    artistIds: ["artist"],
    durationSeconds: 180,
  },
  {
    id: "second",
    title: "Second Track",
    albumId: "album",
    artist: "Fixture Artist",
    artistIds: ["artist"],
    durationSeconds: 180,
  },
];
const albums: ReadonlyArray<Album> = [
  {
    id: "album",
    title: "Fixture Album",
    artist: "Fixture Artist",
    artistIds: ["artist"],
    coverId: "album",
    year: 2025,
    addedAt: 1,
  },
];
const artists = [{ id: "artist", title: "Fixture Artist" }];
const books: ReadonlyArray<Book> = [
  {
    id: "book",
    title: "Fixture Book",
    durationSeconds: 60,
    parts: [30, 30],
    coverId: "book",
    addedAt: 1,
    authors: ["Fixture Author"],
    narrators: [],
    series: [],
    chapters: [
      { title: "Chapter 1", startSeconds: 0 },
      { title: "Chapter 2", startSeconds: 30 },
    ],
    formats: [{ contentType: "audio/flac" }],
    updatedAt: 1,
  },
];
const shows: ReadonlyArray<Show> = [
  {
    id: "show",
    title: "Fixture Show",
    episodes: [
      {
        id: "episode",
        title: "Fixture Episode",
        showId: "show",
        libraryId: "shows",
        durationSeconds: 60,
        publishedAt: 1,
        formats: [{ contentType: "audio/flac" }],
      },
    ],
    episodeCount: 1,
    updatedAt: 1,
  },
];

function fixtureFile(id: string, durationSeconds: number) {
  return {
    url: Redacted.make(`fixture://audio/${id}`),
    durationSeconds,
    contentType: "audio/flac",
  };
}

const missing = Effect.fail(new SourceFailure({ reason: "missing" }));
const spokenMedia = ({ kind, id }: SpokenItem) => {
  const files: PlaybackMedia["files"] | undefined =
    kind === "book" && id === "book"
      ? [fixtureFile("book-1", 30), fixtureFile("book-2", 30)]
      : kind === "episode" && id === "episode"
        ? [fixtureFile("episode", 60)]
        : undefined;
  return files ? Effect.succeed<PlaybackMedia>({ files }) : missing;
};
const spokenKey = ({ kind, id }: SpokenItem) => `${kind}/${id}`;
const favouriteKey = ({ kind, id }: Favourite) => `${kind}/${id}`;

/** As Navidrome does, it forgets what a device plays this long after the Track should be over. */
const NOW_PLAYING_GRACE_MILLIS = 5000;

/** One made-up account per Source. Each client has its own sign-in and shares server data. */
export const makePretendServerWith = Effect.fnUntraced(function* (tracks: ReadonlyArray<Track>) {
  const libraryChanges = yield* PubSub.unbounded<void>();
  let online = true;
  let queue: SharedQueue | undefined;
  const queueSaves: Array<SharedQueue> = [];
  let playlistTracks = ["first"];
  const playlist = () => ({
    id: "playlist",
    title: "Fixture Playlist",
    editable: true,
    trackCount: playlistTracks.length,
    revision: String(playlistTracks.length),
    trackIds: playlistTracks,
  });
  let upNext: ReadonlyArray<UpNextEpisode> = [];
  const favourites = new Map<string, Favourite>();
  const lastPlayed = new Map<string, number>();
  const nowPlaying = new Map<string, NowPlaying>();
  const findTrack = (id: string) => tracks.find((track) => track.id === id);
  const progress = new Map<string, SpokenItem & Progress>();
  const bookmarks = new Map<string, Map<number, Bookmark>>();

  function connection(kind: "music" | "books-and-shows") {
    let signedIn = false;
    const offline = Effect.fail(new SourceFailure({ reason: "offline" }));
    const rejected = Effect.fail(new SourceFailure({ reason: "sign-in-required" }));
    const token = `fixture-session/${kind}`;

    function request<A, R>(operation: string, action: SourceEffect<A, R>, needsSignIn = true) {
      return logOperation(
        `server.${kind}.${operation}`,
        Effect.suspend(() => {
          if (!online) return offline;
          if (needsSignIn && !signedIn) return rejected;
          return action;
        }),
      );
    }

    return {
      request,
      methods: {
        signIn: (_address: string, credentials: SourceSignIn, save: SaveSourceSession) =>
          request(
            "sign-in",
            Effect.suspend(() => {
              const accepted =
                credentials.kind === "api-key"
                  ? Redacted.value(credentials.key) === "fixture-key"
                  : credentials.username === "fixture" &&
                    Redacted.value(credentials.password) === "fixture-password";
              if (!accepted) return rejected;
              const session = Redacted.make(token);
              return save(session).pipe(
                Effect.mapError(() => new SourceFailure({ reason: "credential-storage" })),
                Effect.map(() => {
                  signedIn = true;
                  return session;
                }),
              );
            }),
            false,
          ),
        restore: (_address: string, session: Redacted.Redacted) =>
          request(
            "restore-session",
            Effect.suspend(() => {
              if (Redacted.value(session) !== token) return rejected;
              signedIn = true;
              return Effect.void;
            }),
            false,
          ),
        signInState: Effect.sync(() =>
          signedIn ? ("signed-in" as const) : ("signed-out" as const),
        ),
        checkReachability: request("check-reachability", Effect.void, false),
        disconnect: Effect.sync(() => {
          signedIn = false;
        }),
      },
    };
  }

  function music(): MusicSourceService {
    const { request, methods } = connection("music");
    return {
      ...methods,
      readLibrary: Stream.fromEffect(
        request("read-library", Effect.succeed({ tracks, albums, artists, unreadable: [] })),
      ),
      readMusicForHome: Stream.fromEffect(
        request(
          "read-music-for-home",
          Effect.succeed({ tracks, albums, artists: [], unreadable: [] }),
        ),
      ),
      readScan: request("read-scan", Effect.succeed({ finishedAt: 1, trackCount: tracks.length })),
      resolveCover: (id) =>
        request(
          "resolve-cover",
          id === "album" ? Effect.succeed(Redacted.make("fixture://cover/album")) : missing,
        ),
      readPlaylists: request(
        "read-playlists",
        Effect.sync(() => {
          const { trackIds: _, ...summary } = playlist();
          return { items: [summary], unreadable: [] };
        }),
      ),
      readPlaylist: (id) =>
        request("read-playlist", id === "playlist" ? Effect.sync(playlist) : missing),
      addPlaylistTracks: (id, trackIds) =>
        request(
          "add-playlist-tracks",
          Effect.suspend(() => {
            if (id !== "playlist") return missing;
            const known = trackIds.filter((trackId) =>
              tracks.some(({ id: one }) => one === trackId),
            );
            playlistTracks = [...playlistTracks, ...known];
            return Effect.void;
          }),
        ),
      readFavourites: request(
        "read-favourites",
        Effect.sync(() => ({ items: Array.from(favourites.values()), unreadable: [] })),
      ),
      setFavourite: (item, value) =>
        request(
          "set-favourite",
          Effect.sync(() => {
            if (value) favourites.set(favouriteKey(item), item);
            else favourites.delete(favouriteKey(item));
          }),
        ),
      clockAhead: Effect.succeed(0),
      readQueue: request(
        "read-queue",
        Effect.sync(() => queue),
      ),
      saveQueue: ({ trackIds, ...place }) =>
        request(
          "save-queue",
          Effect.map(Clock.currentTimeMillis, (savedAt) => {
            queue = { ...place, tracks: trackIds.flatMap((id) => findTrack(id) ?? []), savedAt };
            queueSaves.push(queue);
          }),
        ),
      readNowPlaying: request(
        "read-now-playing",
        Effect.map(Clock.currentTimeMillis, (now) =>
          Array.from(nowPlaying.values()).filter(({ trackId, startedAt }) => {
            const { durationSeconds = 0 } = findTrack(trackId) ?? {};
            return now < startedAt + durationSeconds * 1000 + NOW_PLAYING_GRACE_MILLIS;
          }),
        ),
      ),
      reportNowPlaying: (trackId, device, positionSeconds) =>
        request(
          "report-now-playing",
          Effect.map(Clock.currentTimeMillis, (now) => {
            nowPlaying.set(device, { trackId, device, startedAt: now - positionSeconds * 1000 });
          }),
        ),
      reportStopped: (trackId, device) =>
        request(
          "report-stopped",
          Effect.sync(() => {
            if (nowPlaying.get(device)?.trackId === trackId) nowPlaying.delete(device);
          }),
        ),
      reportPlay: (trackId, playedAt) =>
        request(
          "report-play",
          Effect.sync(() => {
            lastPlayed.set(trackId, Math.max(lastPlayed.get(trackId) ?? 0, playedAt));
          }),
        ),
      readLastPlayedAt: (trackId) =>
        request(
          "read-last-played",
          Effect.sync(() => lastPlayed.get(trackId)),
        ),
      resolveTrack: (trackId) =>
        request(
          "resolve-track",
          Effect.suspend(() => {
            const track = findTrack(trackId);
            return track
              ? Effect.succeed<PlaybackMedia>({
                  files: [fixtureFile(track.id, track.durationSeconds)],
                })
              : missing;
          }),
        ),
    };
  }

  function booksAndShows(): BooksAndShowsSourceService {
    const { request, methods } = connection("books-and-shows");
    return {
      ...methods,
      readBooks: (known) =>
        Stream.fromEffect(
          request(
            "read-books",
            Effect.sync(() => ({
              books: books.filter(({ id }) => !known(id)),
              unchanged: books.flatMap(({ id }) => (known(id) ? [id] : [])),
              authors: [{ id: "author", title: "Fixture Author" }],
              series: [],
              collections: [{ id: "collection", title: "Fixture Collection", bookIds: ["book"] }],
              unreadable: [],
              share: 1,
            })),
          ),
        ),
      readShows: (known, among) =>
        Stream.fromEffect(
          request(
            "read-shows",
            Effect.sync(() => {
              const read = shows.filter(({ id }) => among?.has(id) !== false && !known(id));
              return {
                shows: read,
                unchanged: shows.flatMap((show) => (read.includes(show) ? [] : [show.id])),
                unreadable: [],
                share: 1,
              };
            }),
          ),
        ),
      readBooksForHome: Stream.fromEffect(
        request(
          "read-books-for-home",
          Effect.succeed({
            books,
            unchanged: [],
            authors: [],
            series: [],
            collections: [],
            unreadable: [],
            share: 0,
          }),
        ),
      ),
      readShowsForHome: (publishedSince) =>
        Stream.fromEffect(
          request(
            "read-shows-for-home",
            Effect.sync(() => ({
              shows: shows.filter(({ episodes }) =>
                episodes.some(
                  ({ id, publishedAt = 0 }) =>
                    publishedAt >= publishedSince ||
                    progress.get(`episode/${id}`)?.finished === false,
                ),
              ),
              unchanged: [],
              unreadable: [],
              share: 0,
            })),
          ),
        ),
      resolveCover: (id) =>
        request(
          "resolve-cover",
          id === "book" ? Effect.succeed(Redacted.make("fixture://cover/book")) : missing,
        ),
      libraryChanges: request(
        "watch-library",
        Effect.map(PubSub.subscribe(libraryChanges), Stream.fromSubscription),
      ),
      readEpisodeNotes: ({ id }) =>
        request("read-episode-notes", id === "episode" ? Effect.succeed("Fixture notes") : missing),
      clockAhead: Effect.succeed(0),
      readAllProgress: request(
        "read-all-progress",
        Effect.sync(() => ({
          items: Array.from(progress.values()),
          unreadable: [],
        })),
      ),
      readProgress: (item) =>
        request(
          "read-progress",
          Effect.sync(() => progress.get(spokenKey(item))),
        ),
      saveProgress: (item, value) =>
        request(
          "save-progress",
          Effect.map(Clock.currentTimeMillis, (updatedAt) => {
            progress.set(spokenKey(item), { ...item, ...value, updatedAt });
          }),
        ),
      dismiss: (item) =>
        request(
          "dismiss",
          Effect.map(Clock.currentTimeMillis, (updatedAt) => {
            const known = progress.get(spokenKey(item));
            // It counts as a change of the progress, as it does for Audiobookshelf.
            if (known) progress.set(spokenKey(item), { ...known, dismissed: true, updatedAt });
          }),
        ),
      readBookmarks: (id) =>
        request(
          "read-bookmarks",
          Effect.sync(() => Array.from(bookmarks.get(id)?.values() ?? [])),
        ),
      readAllBookmarks: request(
        "read-all-bookmarks",
        Effect.sync(() => ({
          items: Array.from(bookmarks).flatMap(([bookId, entries]) =>
            Array.from(entries.values(), (item) => ({ bookId, ...item })),
          ),
          unreadable: [],
        })),
      ),
      saveBookmark: (id, bookmark) =>
        request(
          "save-bookmark",
          Effect.sync(() => {
            const entries = bookmarks.get(id) ?? new Map<number, Bookmark>();
            entries.set(bookmark.positionSeconds, bookmark);
            bookmarks.set(id, entries);
          }),
        ),
      removeBookmark: (id, positionSeconds) =>
        request(
          "remove-bookmark",
          Effect.sync(() => {
            bookmarks.get(id)?.delete(positionSeconds);
          }),
        ),
      readUpNext: request(
        "read-up-next",
        Effect.sync(() => upNext),
      ),
      changeUpNext: (edit) =>
        request(
          "change-up-next",
          Effect.sync(() => {
            upNext = applyUpNextEdit(upNext, edit);
            return upNext;
          }),
        ),
      resolveSpoken: (item) => request("resolve-spoken", spokenMedia(item)),
      resolveOriginals: (item) => request("resolve-originals", spokenMedia(item)),
    };
  }

  return {
    music,
    booksAndShows,
    /** Every save of the Queue so far, the latest last. */
    queueSaves: (): ReadonlyArray<SharedQueue> => queueSaves,
    signalLibraryChange: Effect.suspend(() =>
      online ? Effect.asVoid(PubSub.publish(libraryChanges, undefined)) : Effect.void,
    ),
    setOnline: (value: boolean) =>
      Effect.sync(() => {
        online = value;
      }),
  };
});

export const makePretendServer = makePretendServerWith(fixtureTracks);
