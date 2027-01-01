import { md5 } from "@noble/hashes/legacy.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  Network,
  requestServer,
  SourceFailure,
  type Favourite,
  type MusicPlaylistService,
  type MusicSourceService,
  type QueueSharing,
  type SourceAccountConnection,
  type NetworkService,
  type ServerReply,
  type SourceSignIn,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import {
  type LibraryEndpoint,
  libraryReply,
  readLibrary,
  readMusicForHome,
  readScan,
} from "./navidrome-library.ts";
import { makePlaylists, type PlaylistEndpoint, playlistReply } from "./navidrome-playlists.ts";
import { makeQueueSharing, type QueueEndpoint, queueReply } from "./navidrome-queue.ts";
import { logMalformed } from "./read-items.ts";
import { followServerClock } from "./server-clock.ts";
import { resolveTrack, type StreamEndpoint, streamReply } from "./navidrome-stream.ts";

const Starred = Schema.Array(Schema.Unknown);
const Starred2 = Schema.Struct({
  song: Schema.optionalKey(Starred),
  album: Schema.optionalKey(Starred),
  artist: Schema.optionalKey(Starred),
});
const favouriteId = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.NonEmptyString }));
const favouriteParameter = { track: "id", album: "albumId", artist: "artistId" } as const;
/** What needs the listener to be signed in. */
type SignedInEndpoint =
  | "getStarred2"
  | "star"
  | "unstar"
  | LibraryEndpoint
  | StreamEndpoint
  | PlaylistEndpoint
  | QueueEndpoint;

const Reply = Schema.Struct({
  "subsonic-response": Schema.Struct({
    status: Schema.Literals(["ok", "failed"]),
    type: Schema.Literal("navidrome"),
    serverVersion: Schema.String,
    tokenInfo: Schema.optional(Schema.Struct({ username: Schema.NonEmptyString })),
    error: Schema.optional(Schema.Struct({ code: Schema.Int })),
    starred2: Schema.optionalKey(Schema.Unknown),
    ...libraryReply,
    ...playlistReply,
    ...queueReply,
    ...streamReply,
  }),
});

const Credentials = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("api-key"), key: Schema.NonEmptyString }),
  Schema.Struct({
    kind: Schema.Literal("password"),
    username: Schema.NonEmptyString,
    password: Schema.NonEmptyString,
  }),
]);
type Credentials = typeof Credentials.Type;

const Session = Schema.fromJsonString(
  Schema.Struct({ username: Schema.NonEmptyString, credentials: Credentials }),
);
const readSession = (session: Redacted.Redacted) =>
  Schema.decodeOption(Session)(Redacted.value(session));

const client = { f: "json", v: "1.16.1", c: "Soundfold" };

/** The longest side in pixels. It is sharp on an album's page, and one size means one copy to keep. */
const COVER_SIZE = 600;

/** A parameter with several values is repeated. */
type Params = Readonly<Record<string, string | ReadonlyArray<string>>>;

const form = (params: Params) =>
  Object.entries(params)
    .flatMap(([key, value]) =>
      (typeof value === "string" ? [value] : value).map(
        (one) => `${key}=${encodeURIComponent(one)}`,
      ),
    )
    .join("&");

const fail = (reason: SourceFailure["reason"]) => new SourceFailure({ reason });

function unwrap(credentials: SourceSignIn): Credentials {
  return credentials.kind === "api-key"
    ? { kind: credentials.kind, key: Redacted.value(credentials.key).trim() }
    : {
        kind: credentials.kind,
        username: credentials.username.trim(),
        password: Redacted.value(credentials.password),
      };
}

const passwordParams = Effect.fnUntraced(function* (
  credentials: Extract<Credentials, { kind: "password" }>,
) {
  // OpenSubsonic prescribes MD5 and a fresh, public salt for each request.
  const parts = yield* Effect.replicateEffect(Random.nextIntBetween(0, 2 ** 32), 4);
  const salt = parts.map((part) => part.toString(16).padStart(8, "0")).join("");
  return {
    u: credentials.username,
    s: salt,
    t: bytesToHex(md5(utf8ToBytes(credentials.password + salt))),
  };
});

function supported(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:\s|$)/u.exec(version);
  if (!match) return false;
  return Number(match[1]) >= 1 || Number(match[2]) >= 65;
}

const authenticate = (credentials: Credentials) =>
  credentials.kind === "api-key"
    ? Effect.succeed({ apiKey: credentials.key })
    : passwordParams(credentials);

type Endpoint = "getOpenSubsonicExtensions" | "ping" | "tokenInfo" | SignedInEndpoint;

/** Navidrome answers "200 OK" with a document that says what went wrong. */
const readReply = (endpoint: Endpoint, isSignedIn: boolean) =>
  Effect.fnUntraced(function* ({ status, body }: ServerReply) {
    const editing = endpoint === "star" || endpoint === "unstar" || endpoint === "updatePlaylist";
    if (status === 401 || (status === 403 && !editing)) {
      return yield* fail(isSignedIn ? "sign-in-required" : "refused");
    }
    if (editing && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      return yield* fail("refused");
    }
    if (status >= 500 || status === 408 || status === 429) return yield* fail("server-error");
    if (status !== 200) return yield* fail("invalid-reply");
    const decoded = yield* Schema.decodeUnknownEffect(Reply)(body).pipe(
      Effect.mapError(() => fail("invalid-reply")),
    );
    const result = decoded["subsonic-response"];
    if (!supported(result.serverVersion)) return yield* fail("unsupported-version");
    if (result.status === "failed") {
      const code = result.error?.code;
      if (code === 70) return yield* fail("missing");
      if (editing && (code === 10 || code === 20 || code === 30 || code === 50 || code === 60))
        return yield* fail("refused");
      return yield* fail(
        code === 40 || code === 41 || code === 43 || code === 44 || code === 50
          ? "sign-in-required"
          : "server-error",
      );
    }
    return result;
  });

const request = Effect.fnUntraced(function* (
  address: string,
  endpoint: Endpoint,
  credentials?: Credentials,
  params: Params = {},
  body?: string,
) {
  const path = `${address}/rest/${endpoint}`;
  const auth = credentials && (yield* authenticate(credentials));
  const sent = auth && { ...client, ...auth, ...params };
  return yield* requestServer(
    `navidrome.${endpoint}`,
    sent
      ? {
          // The parameters move to the address when the endpoint wants something else as its body.
          url: Redacted.make(body === undefined ? path : `${path}?${form(sent)}`),
          method: "POST",
          headers: Redacted.make({
            "Content-Type":
              body === undefined ? "application/x-www-form-urlencoded" : "application/json",
          }),
          body: Redacted.make(body ?? form(sent)),
        }
      : { url: Redacted.make(`${path}?${form(client)}`), method: "GET" },
    readReply(endpoint, credentials !== undefined),
  );
});

/** Connects through Navidrome's public OpenSubsonic endpoints. Library and playback build on this connection. */
export const makeNavidrome = (serverNetwork: NetworkService) => {
  const { network, clockAhead } = followServerClock(serverNetwork);
  let version: string | undefined;
  const send = (...args: Parameters<typeof request>) =>
    request(...args).pipe(
      Effect.tap((reply) =>
        Effect.sync(() => {
          version = reply.serverVersion;
        }),
      ),
      Effect.provideService(Network, network),
      Effect.annotateLogs({ source: "music" }),
    );
  return Effect.sync(() => {
    let connected: { readonly address: string; readonly session: Redacted.Redacted } | undefined;
    const signedIn = Effect.suspend(() => {
      const session = connected && Option.getOrUndefined(readSession(connected.session));
      return connected && session
        ? Effect.succeed({ address: connected.address, ...session })
        : Effect.fail(fail("sign-in-required"));
    });
    const ask = (endpoint: SignedInEndpoint, params?: Params, body?: string) =>
      Effect.flatMap(signedIn, ({ address, credentials }) =>
        send(address, endpoint, credentials, params, body),
      );
    /** An address that works by itself, for what the device fetches without our network service. */
    const addressOf = (endpoint: "getCoverArt" | "stream") =>
      Effect.fnUntraced(function* (params: Readonly<Record<string, string>>) {
        const { address, credentials } = yield* signedIn;
        const auth = yield* authenticate(credentials);
        return Redacted.make(
          `${address}/rest/${endpoint}?${form({ ...client, ...auth, ...params })}`,
        );
      });
    const me = Effect.map(signedIn, ({ username }) => username);
    const readFavourites = Effect.gen(function* () {
      const { starred2 } = yield* ask("getStarred2");
      const reply = yield* Schema.decodeUnknownEffect(Starred2)(starred2).pipe(
        Effect.mapError(() => fail("invalid-reply")),
      );
      const items: Array<Favourite> = [];
      const unreadable = new Set<Favourite["kind"]>();
      for (const [kind, entries] of [
        ["track", reply.song],
        ["album", reply.album],
        ["artist", reply.artist],
      ] as const) {
        for (const entry of entries ?? []) {
          const decoded = favouriteId(entry);
          if (Option.isSome(decoded)) items.push({ kind, id: decoded.value.id });
          else {
            unreadable.add(kind);
            yield* logMalformed(`favourite ${kind}`, undefined);
          }
        }
      }
      return { items, unreadable: Array.from(unreadable) };
    });
    return {
      clockAhead,
      readLibrary: readLibrary(ask),
      readMusicForHome: readMusicForHome(ask),
      readScan: readScan(ask),
      reportPlay: (trackId, playedAt) =>
        Effect.asVoid(ask("scrobble", { id: trackId, time: String(playedAt), submission: "true" })),
      readLastPlayedAt: Effect.fnUntraced(function* (trackId) {
        const { song } = yield* ask("getSong", { id: trackId });
        if (!song) return yield* fail("invalid-reply");
        if (song.played === undefined) return undefined;
        if (typeof song.played !== "string") return yield* fail("invalid-reply");
        const playedAt = Date.parse(song.played);
        if (!Number.isFinite(playedAt)) return yield* fail("invalid-reply");
        return playedAt;
      }),
      ...makePlaylists(ask, me),
      ...makeQueueSharing(ask, me),
      readFavourites,
      setFavourite: ({ kind, id }, value) =>
        Effect.gen(function* () {
          yield* ask(value ? "star" : "unstar", { [favouriteParameter[kind]]: id });
          // Navidrome can acknowledge a star on a missing item without storing it.
          const saved = yield* readFavourites;
          const found = saved.items.some((item) => item.kind === kind && item.id === id);
          if (!found && saved.unreadable.includes(kind)) return yield* fail("invalid-reply");
          if (found !== value) {
            return yield* fail("refused");
          }
        }),
      resolveCover: (coverId) =>
        addressOf("getCoverArt")({ id: coverId, size: String(COVER_SIZE) }),
      resolveTrack: resolveTrack(ask, addressOf("stream")),
      signIn: (address, input, save) =>
        Effect.gen(function* () {
          const credentials = unwrap(input);
          if (!Schema.is(Credentials)(credentials)) return yield* fail("sign-in-required");
          yield* send(address, "getOpenSubsonicExtensions");
          const reply = yield* send(
            address,
            credentials.kind === "api-key" ? "tokenInfo" : "ping",
            credentials,
          );
          const username =
            credentials.kind === "password" ? credentials.username : reply.tokenInfo?.username;
          if (!username) return yield* fail("invalid-reply");
          const session = Redacted.make(
            yield* Schema.encodeEffect(Session)({ username, credentials }).pipe(
              Effect.mapError(() => fail("credential-storage")),
            ),
          );
          yield* save(session).pipe(Effect.mapError(() => fail("credential-storage")));
          connected = { address, session };
          return session;
        }),
      restore: (address, session) =>
        Effect.suspend(() => {
          if (Option.isNone(readSession(session))) return Effect.fail(fail("sign-in-required"));
          connected = { address, session };
          return Effect.void;
        }),
      accountName: (session) => {
        const decoded = readSession(session);
        return Option.isSome(decoded) ? decoded.value.username : undefined;
      },
      serverVersion: () => version,
      signInState: Effect.sync(() => (connected ? "signed-in" : "signed-out")),
      checkReachability: Effect.suspend(() => {
        if (!connected) return Effect.void;
        const session = readSession(connected.session);
        return Option.isSome(session)
          ? send(connected.address, "ping", session.value.credentials).pipe(Effect.asVoid)
          : Effect.fail(fail("sign-in-required"));
      }),
      disconnect: Effect.sync(() => {
        connected = undefined;
      }),
    } satisfies SourceAccountConnection &
      Pick<
        MusicSourceService,
        | "readLibrary"
        | "readMusicForHome"
        | "readScan"
        | "resolveCover"
        | "resolveTrack"
        | "readFavourites"
        | "setFavourite"
        | keyof MusicPlaylistService
        | keyof QueueSharing
        | "reportPlay"
        | "readLastPlayedAt"
      >;
  });
};
export { makeAudiobookshelf } from "./audiobookshelf.ts";
