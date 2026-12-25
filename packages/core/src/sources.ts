import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
import type { PlaybackMedia } from "./player.ts";

export class SourceFailure extends Data.TaggedError("SourceFailure")<{
  readonly reason:
    | "offline"
    | "unreachable"
    | "untrusted-certificate"
    | "server-error"
    | "unsupported-version"
    | "sign-in-required"
    | "refused"
    | "missing"
    | "invalid-reply";
}> {}

export type SourceEffect<A> = Effect.Effect<A, SourceFailure>;
export type SourceSignIn =
  | {
      readonly kind: "password";
      readonly username: string;
      readonly password: Redacted.Redacted;
    }
  | { readonly kind: "api-key"; readonly key: Redacted.Redacted };

export type SourceSession = Redacted.Redacted;
/** @public */
export type SignInState = "signed-out" | "signed-in" | "sign-in-required";

interface Connection<SignIn> {
  readonly signIn: (address: string, credentials: SignIn) => SourceEffect<SourceSession>;
  readonly restore: (address: string, session: SourceSession) => SourceEffect<void>;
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
  readonly albums: ReadonlyArray<LibraryName & { readonly artistIds: ReadonlyArray<string> }>;
  readonly artists: ReadonlyArray<LibraryName>;
  readonly scanFinishedAt?: number;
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

export interface MusicSourceService extends Connection<SourceSignIn> {
  readonly readLibrary: SourceEffect<MusicLibrary>;
  readonly readScanStamp: SourceEffect<number | undefined>;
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

export interface BooksAndShowsSourceService extends Connection<
  Extract<SourceSignIn, { kind: "password" }>
> {
  readonly readBooks: SourceEffect<ReadonlyArray<Book>>;
  readonly readShows: SourceEffect<ReadonlyArray<Show>>;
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
