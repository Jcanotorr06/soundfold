import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { AudioCapabilities, PlaybackMedia } from "./player.ts";
import type { SecureStorageFailure } from "./storage.ts";

export class SourceFailure extends Data.TaggedError("SourceFailure")<{
  readonly reason:
    | "invalid-address"
    | "http-confirmation-required"
    /** Another account than the one whose data is on this device. */
    | "replacement-confirmation-required"
    /** An account's data couldn't be removed from this device. */
    | "removal-failed"
    | "offline"
    | "unreachable"
    | "untrusted-certificate"
    | "server-error"
    | "unsupported-version"
    | "sign-in-required"
    | "credential-storage"
    | "refused"
    | "missing"
    | "invalid-reply";
}> {}

export type SourceEffect<A, R = never> = Effect.Effect<A, SourceFailure, R>;
export type SourceSignIn =
  | {
      readonly kind: "password";
      readonly username: string;
      readonly password: Redacted.Redacted;
    }
  | { readonly kind: "api-key"; readonly key: Redacted.Redacted };

export type SourceSession = Redacted.Redacted;
export type SaveSourceSession = (
  session: SourceSession,
) => Effect.Effect<void, SecureStorageFailure>;
/** @public */
export type SignInState = "signed-out" | "signed-in" | "sign-in-required";

export interface SourceConnection<SignIn> {
  /**
   * How far the server's clock is ahead of this device's, in milliseconds, or nothing where its replies
   * don't say.
   */
  readonly clockAhead?: Effect.Effect<number | undefined>;
  /** Store new credentials through the core's callback before using them, including on refresh. */
  readonly signIn: (
    address: string,
    credentials: SignIn,
    save: SaveSourceSession,
  ) => SourceEffect<SourceSession>;
  readonly restore: (
    address: string,
    session: SourceSession,
    save: SaveSourceSession,
  ) => SourceEffect<void>;
  readonly signInState: Effect.Effect<SignInState>;
  readonly checkReachability: SourceEffect<void>;
  readonly disconnect: SourceEffect<void>;
}

// Schemas, because the copy on the device is checked against them when it is read again.
const libraryName = {
  id: Schema.String,
  title: Schema.String,
  sortTitle: Schema.optionalKey(Schema.String),
  coverId: Schema.optionalKey(Schema.String),
  libraryId: Schema.optionalKey(Schema.String),
  addedAt: Schema.optionalKey(Schema.Finite),
};
/** When the server last knew it to be played. The device's own plays can be later. */
const playedAt = Schema.optionalKey(Schema.Finite);
export const LibraryName = Schema.Struct(libraryName);
export type LibraryName = typeof LibraryName.Type;

const credits = {
  /** Everyone it is by, as the server writes it. */
  artist: Schema.String,
  artistIds: Schema.Array(Schema.String),
};

export const Track = Schema.Struct({
  ...libraryName,
  ...credits,
  albumId: Schema.String,
  durationSeconds: Schema.Finite,
  playedAt,
  trackNumber: Schema.optionalKey(Schema.Finite),
  discNumber: Schema.optionalKey(Schema.Finite),
  trackGainDb: Schema.optionalKey(Schema.Finite),
  trackPeak: Schema.optionalKey(Schema.Finite),
  albumGainDb: Schema.optionalKey(Schema.Finite),
  albumPeak: Schema.optionalKey(Schema.Finite),
});
export type Track = typeof Track.Type;

export const Album = Schema.Struct({
  ...libraryName,
  ...credits,
  year: Schema.optionalKey(Schema.Finite),
  playedAt,
  /** By name, which is all that tells one from another. */
  genres: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Album = typeof Album.Type;

/** Part of the music Library, so that the first one can be used while the rest arrive. */
export type MusicLibraryPart = {
  readonly tracks: ReadonlyArray<Track>;
  readonly albums: ReadonlyArray<Album>;
  readonly artists: ReadonlyArray<LibraryName>;
  /** Which libraries the server divides its music into, once they are known. */
  readonly libraries?: ReadonlyArray<LibraryName>;
  /** What the server listed but Soundfold couldn't read, by its ID if it had one. */
  readonly unreadable: ReadonlyArray<string | undefined>;
};

export type MusicScan = {
  /** When the server last finished looking for changed files. Missing while it is looking. */
  readonly finishedAt?: number;
  /** How many Tracks it has, including any that this account can't see. */
  readonly trackCount: number;
};

const playlistSummary = {
  ...libraryName,
  /** Whose it is, when it isn't the listener's own. */
  owner: Schema.optionalKey(Schema.String),
  editable: Schema.Boolean,
  /** Also counts Tracks that the server lists but leaves out, such as those whose file is missing. */
  trackCount: Schema.Finite,
  /** Another one after each change. Missing when the server can't say, as for a smart playlist. */
  revision: Schema.optionalKey(Schema.String),
};
export const PlaylistSummary = Schema.Struct(playlistSummary);
export type PlaylistSummary = typeof PlaylistSummary.Type;
/** The same Track can be in it more than once. */
export const Playlist = Schema.Struct({
  ...playlistSummary,
  trackIds: Schema.Array(Schema.String),
});
export type Playlist = typeof Playlist.Type;
interface MusicPlaylists {
  readonly items: ReadonlyArray<PlaylistSummary>;
  /** What the server listed but Soundfold couldn't read, by its ID if it had one. */
  readonly unreadable: ReadonlyArray<string | undefined>;
}
export type Favourite = { readonly kind: "track" | "album" | "artist"; readonly id: string };
interface MusicFavourites {
  readonly items: ReadonlyArray<Favourite>;
  /** Kinds with a malformed entry. An unlisted ID of that kind might still be a favourite. */
  readonly unreadable: ReadonlyArray<Favourite["kind"]>;
}
/** The Queue that a playing device saved for the others. docs/listening.md#the-shared-queue */
export type SharedQueue = {
  /** Whole Tracks, so that playing it never waits for the library. */
  readonly tracks: ReadonlyArray<Track>;
  readonly index: number;
  readonly positionSeconds: number;
  /** The name that whoever saved it goes by. It can be another Subsonic app. */
  readonly device: string;
  /** By the server's clock. */
  readonly savedAt: number;
};
/** What a device of this account plays. */
export type NowPlaying = {
  readonly trackId: string;
  readonly device: string;
  /** When its Track would have begun to be where it is now, by this device's clock. */
  readonly startedAt: number;
};

export interface SourceAccountConnection extends SourceConnection<SourceSignIn> {
  /** Keep a rotating session ready while the client is running. */
  readonly maintainSession?: SourceEffect<never>;
  /** Waits for the end of a renewal that is under way, by when the new session is saved. */
  readonly sessionSaved?: Effect.Effect<void>;
  readonly accountName: (session: SourceSession) => string | undefined;
  /** As the server last said it. */
  readonly serverVersion?: () => string | undefined;
}

export interface MusicPlaylistService {
  /** The listener's own, and those that others made public. */
  readonly readPlaylists: SourceEffect<MusicPlaylists>;
  readonly readPlaylist: (playlistId: string) => SourceEffect<Playlist>;
  /**
   * Puts Tracks at the end, all of them or none. A server may answer that it did and leave out Tracks
   * that it doesn't have.
   */
  readonly addPlaylistTracks: (
    playlistId: string,
    trackIds: ReadonlyArray<string>,
  ) => SourceEffect<void>;
}

export interface MusicSourceService extends SourceConnection<SourceSignIn>, MusicPlaylistService {
  /**
   * Everything, in parts. It ends without a failure only when nothing was left out, so a Source must
   * fail if it can't tell an empty reply from an error.
   */
  readonly readLibrary: Stream.Stream<MusicLibraryPart, SourceFailure>;
  /**
   * What Home shows of the Library on a new device, from a few quick requests: the newest albums, and
   * then their Tracks. The whole Library has it too.
   */
  readonly readMusicForHome: Stream.Stream<MusicLibraryPart, SourceFailure>;
  readonly readScan: SourceEffect<MusicScan>;
  readonly resolveCover: (coverId: string) => SourceEffect<Redacted.Redacted>;
  readonly readFavourites: SourceEffect<MusicFavourites>;
  readonly setFavourite: (item: Favourite, favourite: boolean) => SourceEffect<void>;
  /** It can read as nothing for a moment while another device is saving it. */
  readonly readQueue: SourceEffect<SharedQueue | undefined>;
  readonly saveQueue: (
    place: Pick<SharedQueue, "index" | "positionSeconds" | "device"> & {
      readonly trackIds: ReadonlyArray<string>;
    },
  ) => SourceEffect<void>;
  /** What each device of this account plays that said so, until its Track is over or it says it stopped. */
  readonly readNowPlaying: SourceEffect<ReadonlyArray<NowPlaying>>;
  readonly reportNowPlaying: (
    trackId: string,
    device: string,
    positionSeconds: number,
  ) => SourceEffect<void>;
  readonly reportStopped: (trackId: string, device: string) => SourceEffect<void>;
  readonly reportPlay: (trackId: string, playedAt: number) => SourceEffect<void>;
  readonly readLastPlayedAt: (trackId: string) => SourceEffect<number | undefined>;
  readonly resolveTrack: (
    trackId: string,
    capabilities: AudioCapabilities,
  ) => SourceEffect<PlaybackMedia>;
  // Lyrics, Instant mix and the rest of playlist editing are later releases.
}

/**
 * What kinds of audio the files of a Book or an Episode are, each once. Missing in a copy from an older
 * app until the server is asked again.
 */
const formats = Schema.optionalKey(
  Schema.Array(
    Schema.Struct({
      contentType: Schema.optionalKey(Schema.String),
      codec: Schema.optionalKey(Schema.String),
    }),
  ),
);

export const Book = Schema.Struct({
  ...libraryName,
  // By name, because a server that divides its Books gives the same author an ID in each part.
  authors: Schema.Array(Schema.String),
  narrators: Schema.Array(Schema.String),
  series: Schema.Array(
    Schema.Struct({
      title: Schema.String,
      /** Which one it is, as the server writes it, such as "2" or "1.5". */
      sequence: Schema.optionalKey(Schema.String),
    }),
  ),
  year: Schema.optionalKey(Schema.String),
  durationSeconds: Schema.Finite,
  chapters: Schema.Array(Schema.Struct({ title: Schema.String, startSeconds: Schema.Finite })),
  /** How long each file is, when there are several. */
  parts: Schema.optionalKey(
    Schema.TupleWithRest(Schema.Tuple([Schema.Finite, Schema.Finite]), [Schema.Finite]),
  ),
  formats,
  updatedAt: Schema.Finite,
});
export type Book = typeof Book.Type;

export const BookCollection = Schema.Struct({
  ...libraryName,
  /** In the collection's own order. */
  bookIds: Schema.Array(Schema.String),
});
export type BookCollection = typeof BookCollection.Type;

/** Part of a Library, so that its first items can be used while the rest arrive. */
export type LibraryPart = {
  /** Which libraries the server divides them into, once they are known. */
  readonly libraries?: ReadonlyArray<LibraryName>;
  /** The Books or Shows that the device already has as they are now, by ID. */
  readonly unchanged: ReadonlyArray<string>;
  /** What the server listed but Soundfold couldn't read, by its ID if it had one. */
  readonly unreadable: ReadonlyArray<string | undefined>;
  /** How much of the whole has arrived with this part, from 0 to 1. */
  readonly share: number;
};

export type BooksLibraryPart = LibraryPart & {
  readonly books: ReadonlyArray<Book>;
  /** What the server knows beyond their names. Each can be there more than once. */
  readonly authors: ReadonlyArray<LibraryName>;
  readonly series: ReadonlyArray<LibraryName>;
  readonly collections: ReadonlyArray<BookCollection>;
};

export const Episode = Schema.Struct({
  ...libraryName,
  showId: Schema.String,
  /** Missing when neither its feed nor its file says so. */
  publishedAt: Schema.optionalKey(Schema.Finite),
  durationSeconds: Schema.Finite,
  formats,
});
export type Episode = typeof Episode.Type;

export const Show = Schema.Struct({
  ...libraryName,
  author: Schema.optionalKey(Schema.String),
  /** Those that the server holds, in no order. They are kept with their Show, because both change at once. */
  episodes: Schema.Array(Episode),
  /** How many the server says that it holds. */
  episodeCount: Schema.Finite,
  updatedAt: Schema.Finite,
});
export type Show = typeof Show.Type;

export type ShowsLibraryPart = LibraryPart & { readonly shows: ReadonlyArray<Show> };
export type SpokenItem = { readonly kind: "book" | "episode"; readonly id: string };
/** What it takes to find the audio. The server keeps an Episode with its Show. */
export type SpokenMedia =
  | { readonly kind: "book"; readonly id: string }
  | { readonly kind: "episode"; readonly id: string; readonly showId: string };
export type Progress = {
  readonly positionSeconds: number;
  readonly updatedAt: number;
  readonly finished: boolean;
  readonly dismissed: boolean;
};
interface AllProgress {
  readonly items: ReadonlyArray<SpokenItem & Progress>;
  /** What couldn't be read, or nothing for one that doesn't say what it is about. */
  readonly unreadable: ReadonlyArray<SpokenItem | undefined>;
}
export type Bookmark = { readonly positionSeconds: number; readonly title: string };
export type BookBookmark = Bookmark & { readonly bookId: string };
interface AllBookmarks {
  readonly items: ReadonlyArray<BookBookmark>;
  /** Book IDs whose bookmarks couldn't all be read. */
  readonly unreadable: ReadonlyArray<string | undefined>;
}
export const UpNextEpisode = Schema.Struct({
  id: Schema.NonEmptyString,
  showId: Schema.NonEmptyString,
  libraryId: Schema.NonEmptyString,
});
export type UpNextEpisode = typeof UpNextEpisode.Type;

export const UpNextEdit = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("add"),
    episode: UpNextEpisode,
    at: Schema.Literals(["first", "last"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("move"),
    episodeId: Schema.NonEmptyString,
    nearId: Schema.NonEmptyString,
    side: Schema.Literals(["before", "after"]),
    fallbackId: Schema.optionalKey(Schema.NonEmptyString),
  }),
  Schema.Struct({ kind: Schema.Literal("remove"), episodeId: Schema.NonEmptyString }),
]);
export type UpNextEdit = typeof UpNextEdit.Type;

export interface BooksAndShowsSourceService extends SourceConnection<
  Extract<SourceSignIn, { kind: "password" }>
> {
  /**
   * All the Books that can be heard, in parts, however the server divides them. It reads again only
   * those that differ from what `known` gives. It ends without a failure only when nothing was left
   * out, so a Source must fail if the list changed while it was read.
   */
  readonly readBooks: (
    known: (bookId: string) => Book | undefined,
  ) => Stream.Stream<BooksLibraryPart, SourceFailure>;
  /**
   * All the Shows with their Episodes, in the same way. An Episode's notes aren't part of it. With `among`,
   * it reads none but these, and takes the others for unchanged.
   */
  readonly readShows: (
    known: (showId: string) => Show | undefined,
    among?: ReadonlySet<string>,
  ) => Stream.Stream<ShowsLibraryPart, SourceFailure>;
  /**
   * What Home shows of the Books on a new device, from a few quick requests: those that were begun, and the
   * newest. The whole Library has it too.
   */
  readonly readBooksForHome: Stream.Stream<BooksLibraryPart, SourceFailure>;
  /**
   * The same of the Shows: those with an Episode that was begun, or that was published since then and isn't
   * finished. Each comes with all its Episodes, and one that can't be read stays as it is known.
   */
  readonly readShowsForHome: (
    publishedSince: number,
    known: (showId: string) => Show | undefined,
  ) => Stream.Stream<ShowsLibraryPart, SourceFailure>;
  readonly resolveCover: (coverId: string) => SourceEffect<Redacted.Redacted>;
  /** Live notifications are a prompt to refresh the cached Library. */
  readonly libraryChanges: Effect.Effect<
    Stream.Stream<void, SourceFailure>,
    SourceFailure,
    Scope.Scope
  >;
  /** As the server has them, which can be HTML that anyone wrote. */
  readonly readEpisodeNotes: (
    episode: Pick<Episode, "id" | "showId">,
  ) => SourceEffect<string | undefined>;
  /** Of every Book and Episode that was begun. */
  readonly readAllProgress: SourceEffect<AllProgress>;
  readonly readProgress: (item: SpokenMedia) => SourceEffect<Progress | undefined>;
  readonly saveProgress: (
    item: SpokenMedia,
    progress: Omit<Progress, "updatedAt"> & { readonly durationSeconds: number },
  ) => SourceEffect<void>;
  /** Stops offering to resume it, on every device. Whatever Place the server has stays as it is. */
  readonly dismiss: (item: SpokenMedia) => SourceEffect<void>;
  readonly readBookmarks: (bookId: string) => SourceEffect<ReadonlyArray<Bookmark>>;
  readonly readAllBookmarks: SourceEffect<AllBookmarks>;
  readonly saveBookmark: (bookId: string, bookmark: Bookmark) => SourceEffect<void>;
  readonly removeBookmark: (bookId: string, positionSeconds: number) => SourceEffect<void>;
  /** Reads the latest order within each library and merges any duplicate managed playlists. */
  readonly readUpNext: SourceEffect<ReadonlyArray<UpNextEpisode>>;
  /** Applies one edit to the latest server list, keeping the device's order between libraries. */
  readonly changeUpNext: (
    edit: UpNextEdit,
    previous?: ReadonlyArray<UpNextEpisode>,
  ) => SourceEffect<ReadonlyArray<UpNextEpisode>>;
  readonly resolveSpoken: (
    item: SpokenMedia,
    capabilities: AudioCapabilities,
  ) => SourceEffect<PlaybackMedia>;
  /**
   * The files as the server has them, for a Download. Asking for them neither counts as listening nor
   * touches what this device plays.
   */
  readonly resolveOriginals: (item: SpokenMedia) => SourceEffect<PlaybackMedia>;
  // Subscribing and Fetching are later releases.
}

export type QueueSharing = Pick<
  MusicSourceService,
  "readQueue" | "saveQueue" | "readNowPlaying" | "reportNowPlaying" | "reportStopped" | "clockAhead"
>;
/** What the core uses of a music Source. Playback alone also works, as in player checks. */
type PlayableMusicSource = Pick<MusicSourceService, "resolveTrack"> &
  Partial<QueueSharing & Pick<MusicSourceService, "checkReachability">>;
export const MusicSource = Context.Service<PlayableMusicSource>("@soundfold/core/MusicSource");
/** What the core uses of a spoken Source. Playback alone also works in player checks. */
type PlayableSpokenSource = Pick<BooksAndShowsSourceService, "resolveSpoken"> &
  Partial<
    Pick<
      BooksAndShowsSourceService,
      | "checkReachability"
      | "readProgress"
      | "readAllProgress"
      | "clockAhead"
      | "saveProgress"
      | "dismiss"
      | "readAllBookmarks"
      | "saveBookmark"
      | "removeBookmark"
      | "readUpNext"
      | "changeUpNext"
    >
  >;
export const BooksAndShowsSource = Context.Service<PlayableSpokenSource>(
  "@soundfold/core/BooksAndShowsSource",
);
