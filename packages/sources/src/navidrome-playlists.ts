import {
  SourceFailure,
  type MusicSourceService,
  type Playlist,
  type PlaylistSummary,
  type SourceEffect,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** The parts of a reply that hold playlists. */
export const playlistReply = {
  // An account without any gets an empty list.
  playlists: Schema.optional(
    Schema.Struct({ playlist: Schema.optional(Schema.Array(Schema.Unknown)) }),
  ),
  playlist: Schema.optional(Schema.Unknown),
};
const Reply = Schema.Struct(playlistReply);

export type PlaylistEndpoint = "getPlaylists" | "getPlaylist" | "updatePlaylist";

const text = Schema.optional(Schema.String);
const summary = {
  id: Schema.NonEmptyString,
  name: Schema.String,
  owner: Schema.NonEmptyString,
  public: Schema.optional(Schema.Boolean),
  /** Somebody else's, a smart one, or one that Navidrome copies from a file. */
  readonly: Schema.optional(Schema.Boolean),
  songCount: Schema.optional(Schema.Finite),
  created: text,
  changed: text,
  coverArt: text,
};
const RawSummary = Schema.Struct(summary);
const decodeSummary = Schema.decodeUnknownOption(RawSummary);
const decodePlaylist = Schema.decodeUnknownOption(
  // An empty one has no entries.
  Schema.Struct({ ...summary, entry: Schema.optional(Schema.Array(Schema.Unknown)) }),
);
const decodeId = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.NonEmptyString }));

const isOwn = ({ owner }: typeof RawSummary.Type, username: string) =>
  owner.toLowerCase() === username.toLowerCase();

function toSummary(raw: typeof RawSummary.Type, username: string): PlaylistSummary {
  const own = isOwn(raw, username);
  const addedAt = raw.created ? Date.parse(raw.created) : Number.NaN;
  return {
    id: raw.id,
    title: raw.name,
    editable: !raw.readonly,
    trackCount: raw.songCount ?? 0,
    ...(own ? {} : { owner: raw.owner }),
    // Reading a smart playlist refreshes it and its date, so an old date doesn't mean that it is the same.
    ...(raw.changed && !(own && raw.readonly) ? { revision: raw.changed } : {}),
    ...(raw.coverArt ? { coverId: raw.coverArt } : {}),
    ...(Number.isNaN(addedAt) ? {} : { addedAt }),
  };
}

const skipped = (kind: "playlist" | "playlist-track", id = "none") =>
  Effect.logWarning("skipped a malformed item").pipe(Effect.annotateLogs({ kind, id }));

const invalidReply = Effect.fail(new SourceFailure({ reason: "invalid-reply" }));

export const makePlaylists = (
  send: (
    endpoint: PlaylistEndpoint,
    params?: Readonly<Record<string, string | ReadonlyArray<string>>>,
  ) => SourceEffect<typeof Reply.Type>,
  username: SourceEffect<string>,
) =>
  ({
    readPlaylists: Effect.gen(function* () {
      const me = yield* username;
      const { playlists } = yield* send("getPlaylists");
      if (!playlists) return yield* invalidReply;
      const items: Array<PlaylistSummary> = [];
      const unreadable: Array<string | undefined> = [];
      for (const raw of playlists.playlist ?? []) {
        const decoded = Option.getOrUndefined(decodeSummary(raw));
        if (!decoded) {
          const id = Option.getOrUndefined(decodeId(raw))?.id;
          unreadable.push(id);
          yield* skipped("playlist", id);
        } else if (decoded.public || isOwn(decoded, me)) {
          // An administrator is also sent what other people keep private.
          items.push(toSummary(decoded, me));
        }
      }
      return { items, unreadable };
    }),
    readPlaylist: Effect.fnUntraced(function* (playlistId: string) {
      const me = yield* username;
      const { playlist } = yield* send("getPlaylist", { id: playlistId });
      const raw = Option.getOrUndefined(decodePlaylist(playlist));
      if (!raw) return yield* invalidReply;
      const trackIds: Array<string> = [];
      for (const entry of raw.entry ?? []) {
        const id = Option.getOrUndefined(decodeId(entry))?.id;
        if (id === undefined) yield* skipped("playlist-track");
        else trackIds.push(id);
      }
      return { ...toSummary(raw, me), trackIds } satisfies Playlist;
    }),
    addPlaylistTracks: (playlistId, trackIds) =>
      Effect.asVoid(send("updatePlaylist", { playlistId, songIdToAdd: trackIds })),
  }) satisfies Pick<MusicSourceService, "readPlaylists" | "readPlaylist" | "addPlaylistTracks">;
