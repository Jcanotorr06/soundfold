import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type { BookParts, PlaybackMedia } from "./player.ts";
import type { SecureStorageFailure } from "./storage.ts";

export class SourceFailure extends Data.TaggedError("SourceFailure")<{
  readonly reason:
    | "invalid-address"
    | "http-confirmation-required"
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

/** @public */
export type LibraryName = {
  readonly id: string;
  readonly title: string;
  readonly sortTitle?: string;
  readonly coverId?: string;
  readonly libraryId?: string;
  readonly addedAt?: number;
};

/** @public */
export type Track = LibraryName & {
  readonly albumId: string;
  readonly artistIds: ReadonlyArray<string>;
  readonly durationSeconds: number;
  readonly trackNumber?: number;
  readonly discNumber?: number;
  readonly trackGainDb?: number;
  readonly trackPeak?: number;
  readonly albumGainDb?: number;
  readonly albumPeak?: number;
};

/** @public */
export type MusicLibrary = {
  readonly tracks: ReadonlyArray<Track>;
  readonly albums: ReadonlyArray<Album>;
  readonly artists: ReadonlyArray<LibraryName>;
  readonly scanFinishedAt?: number;
};

/** @public */
export type Album = LibraryName & {
  readonly artistIds: ReadonlyArray<string>;
  readonly year?: number;
};

export type LibraryPage = {
  readonly offset: number;
  readonly limit: number;
  readonly order?: "recently-added";
};

/** @public */
export type Playlist = LibraryName & {
  readonly owner: string;
  readonly editable: boolean;
  readonly trackIds: ReadonlyArray<string>;
};
export type Favourite = { readonly kind: "track" | "album" | "artist"; readonly id: string };
export type QueuePlace = {
  readonly trackIds: ReadonlyArray<string>;
  readonly index: number;
  readonly positionSeconds: number;
  readonly device: string;
  readonly savedAt: number;
};

export type AudioCapabilities = ReadonlyArray<{
  readonly contentType: string;
  readonly codec?: string;
}>;

export interface SourceAccountConnection extends SourceConnection<SourceSignIn> {
  /** Keep a rotating session ready while the client is running. */
  readonly maintainSession?: SourceEffect<never>;
  readonly accountName: (session: SourceSession) => string | undefined;
}

export interface MusicSourceService extends SourceConnection<SourceSignIn> {
  readonly readLibrary: (page?: LibraryPage) => SourceEffect<MusicLibrary>;
  readonly readScanStamp: SourceEffect<number | undefined>;
  readonly resolveCover: (coverId: string) => SourceEffect<Redacted.Redacted>;
  readonly readPlaylists: SourceEffect<ReadonlyArray<Playlist>>;
  readonly addPlaylistTracks: (
    playlistId: string,
    trackIds: ReadonlyArray<string>,
  ) => SourceEffect<void>;
  readonly readFavourites: SourceEffect<ReadonlyArray<Favourite>>;
  readonly setFavourite: (item: Favourite, favourite: boolean) => SourceEffect<void>;
  readonly readQueue: SourceEffect<QueuePlace | undefined>;
  readonly saveQueue: (place: Omit<QueuePlace, "savedAt">) => SourceEffect<void>;
  readonly readNowPlaying: SourceEffect<
    ReadonlyArray<{ readonly trackId: string; readonly device: string; readonly startedAt: number }>
  >;
  readonly reportNowPlaying: (trackId: string, device: string) => SourceEffect<void>;
  readonly reportPlay: (trackId: string, playedAt: number) => SourceEffect<void>;
  readonly readLastPlayedAt: (trackId: string) => SourceEffect<number | undefined>;
  readonly resolveTrack: (
    trackId: string,
    capabilities: AudioCapabilities,
  ) => SourceEffect<PlaybackMedia>;
  // Lyrics, Instant mix and the rest of playlist editing are later releases.
}

/** @public */
export type Chapter = { readonly title: string; readonly startSeconds: number };
/** @public */
export type Book = LibraryName & {
  readonly authors: ReadonlyArray<string>;
  readonly narrators: ReadonlyArray<string>;
  readonly durationSeconds: number;
  readonly chapters: ReadonlyArray<Chapter>;
  readonly parts?: BookParts;
  readonly series?: string;
  readonly updatedAt: number;
};
/** @public */
export type Episode = LibraryName & {
  readonly showId: string;
  readonly publishedAt: number;
  readonly durationSeconds: number;
};
/** @public */
export type Show = LibraryName & { readonly updatedAt: number };
export type SpokenItem = { readonly kind: "book" | "episode"; readonly id: string };
export type Progress = {
  readonly positionSeconds: number;
  readonly updatedAt: number;
  readonly finished: boolean;
  readonly dismissed: boolean;
};
export type Bookmark = { readonly positionSeconds: number; readonly title: string };
/** @public */
export type UpNextEdit =
  | { readonly kind: "remove"; readonly episodeId: string }
  | {
      readonly kind: "add" | "move";
      readonly episodeId: string;
      readonly beforeEpisodeId?: string;
    };

export interface BooksAndShowsSourceService extends SourceConnection<
  Extract<SourceSignIn, { kind: "password" }>
> {
  readonly readBooks: (page?: LibraryPage) => SourceEffect<ReadonlyArray<Book>>;
  readonly readShows: (page?: LibraryPage) => SourceEffect<ReadonlyArray<Show>>;
  readonly resolveCover: (coverId: string) => SourceEffect<Redacted.Redacted>;
  /** Live notifications are a prompt to refresh the cached Library. */
  readonly libraryChanges: Effect.Effect<
    Stream.Stream<void, SourceFailure>,
    SourceFailure,
    Scope.Scope
  >;
  readonly readEpisodes: (showId: string) => SourceEffect<ReadonlyArray<Episode>>;
  readonly readEpisodeNotes: (episodeId: string) => SourceEffect<string | undefined>;
  readonly readProgress: (item: SpokenItem) => SourceEffect<Progress | undefined>;
  readonly saveProgress: (
    item: SpokenItem,
    progress: Omit<Progress, "updatedAt">,
  ) => SourceEffect<void>;
  readonly readBookmarks: (bookId: string) => SourceEffect<ReadonlyArray<Bookmark>>;
  readonly saveBookmark: (bookId: string, bookmark: Bookmark) => SourceEffect<void>;
  readonly removeBookmark: (bookId: string, positionSeconds: number) => SourceEffect<void>;
  readonly readUpNext: SourceEffect<ReadonlyArray<string>>;
  readonly changeUpNext: (edits: ReadonlyArray<UpNextEdit>) => SourceEffect<void>;
  readonly resolveSpoken: (
    item: SpokenItem,
    capabilities: AudioCapabilities,
  ) => SourceEffect<PlaybackMedia>;
  // Subscribing and Fetching are later releases.
}

export const MusicSource = Context.Service<MusicSourceService>("@soundfold/core/MusicSource");
export const BooksAndShowsSource = Context.Service<BooksAndShowsSourceService>(
  "@soundfold/core/BooksAndShowsSource",
);
