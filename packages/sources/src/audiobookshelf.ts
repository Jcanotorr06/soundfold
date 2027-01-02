import {
  Network,
  requestServer,
  SourceFailure,
  type BooksAndShowsSourceService,
  type NetworkService,
  type SaveSourceSession,
  type ServerReply,
  type SignInState,
  type SourceAccountConnection,
  type SourceSession,
} from "@soundfold/core";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import {
  readAllBookmarks,
  readBookmarks,
  removeBookmark,
  saveBookmark,
} from "./audiobookshelf-bookmarks.ts";
import { watchLibraries } from "./audiobookshelf-events.ts";
import {
  readAllProgress,
  readBooks,
  readBooksForHome,
  readProgress,
  saveProgress,
  dismiss,
} from "./audiobookshelf-library.ts";
import { type Ask, coverPath } from "./audiobookshelf-lists.ts";
import { resolveOriginals, resolveSpoken } from "./audiobookshelf-playback.ts";
import { readEpisodeNotes, readShows, readShowsForHome } from "./audiobookshelf-shows.ts";
import { audiobookshelfUpNext } from "./audiobookshelf-up-next.ts";
import { followServerClock } from "./server-clock.ts";

const Status = Schema.Struct({
  app: Schema.Literal("audiobookshelf"),
  serverVersion: Schema.NonEmptyString,
});

const Account = Schema.Struct({
  username: Schema.NonEmptyString,
  accessToken: Schema.NonEmptyString,
  refreshToken: Schema.NonEmptyString,
});
const TokenReply = Schema.Struct({ user: Account });
const Authorized = Schema.Struct({ user: Schema.Struct({ username: Schema.NonEmptyString }) });
const StoredSession = Schema.fromJsonString(
  Schema.Struct({
    ...Account.fields,
    expiresAt: Schema.Int,
    /** What the server knows this install by. Sessions saved before it could play have none. */
    deviceId: Schema.optionalKey(Schema.String),
  }),
);
const makeDeviceId = Effect.map(
  Effect.all([Random.nextIntBetween(0, 2 ** 32), Random.nextIntBetween(0, 2 ** 32)]),
  (parts) => `soundfold-${parts.map((part) => part.toString(36)).join("-")}`,
);
const AccessClaims = Schema.StringFromBase64Url.pipe(
  Schema.decodeTo(Schema.fromJsonString(Schema.Struct({ exp: Schema.Int, iat: Schema.Int }))),
);
const accessClaims = (accessToken: string) =>
  Schema.decodeUnknownOption(AccessClaims)(accessToken.split(".")[1]);

const refreshBackoff = Schedule.exponential("1 second").pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.minutes(1))),
  ),
);
const readSession = (session: SourceSession) =>
  Schema.decodeOption(StoredSession)(Redacted.value(session));

const fail = (reason: SourceFailure["reason"]) => new SourceFailure({ reason });
const invalidReply = () => fail("invalid-reply");

interface Request {
  /** For the log, without the IDs that a path can hold. */
  readonly name: string;
  readonly path: string;
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | undefined;
}

const readReply = (name: string) =>
  Effect.fnUntraced(function* ({ status, body }: ServerReply) {
    if (status === 401) return yield* fail("sign-in-required");
    if (status === 403) return yield* fail("refused");
    if (status === 400 && (name === "api.playlists.create" || name === "api.playlists.batch.add"))
      return yield* fail("refused");
    if (status === 404) return yield* fail("missing");
    if (status >= 500 || status === 408 || status === 429) return yield* fail("server-error");
    if (status !== 200) return yield* invalidReply();
    return body;
  });

const request = (address: string, { name, path, method, headers, body }: Request) =>
  requestServer(
    `audiobookshelf.${name}`,
    {
      url: Redacted.make(address + path),
      method,
      ...(headers ? { headers: Redacted.make(headers) } : {}),
      ...(body ? { body: Redacted.make(body) } : {}),
    },
    readReply(name),
  );

const json = { "Content-Type": "application/json" };
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Audiobookshelf's local-account connection. Library and playback use this session. */
export const makeAudiobookshelf = Effect.fnUntraced(function* (serverNetwork: NetworkService) {
  const { network, clockAhead } = followServerClock(serverNetwork);
  const lock = yield* Semaphore.make(1);
  const send = (...args: Parameters<typeof request>) =>
    request(...args).pipe(
      Effect.provideService(Network, network),
      Effect.annotateLogs({ source: "books-and-shows" }),
    );

  let account:
    | {
        readonly address: string;
        readonly session: SourceSession;
        readonly save: SaveSourceSession;
        readonly expiresAt: number;
        readonly deviceId: string;
      }
    | undefined;
  let state: SignInState = "signed-out";
  let versionSaid: string | undefined;

  const saveSession = Effect.fnUntraced(function* (
    address: string,
    tokens: typeof Account.Type,
    save: SaveSourceSession,
    deviceId: string,
  ) {
    const claims = accessClaims(tokens.accessToken);
    if (Option.isNone(claims)) return yield* invalidReply();
    const { exp, iat } = claims.value;
    if (exp <= iat) return yield* invalidReply();
    const now = yield* Clock.currentTimeMillis;
    const expiresAt = now + (exp - iat) * 1000;
    const encoded = yield* Schema.encodeEffect(StoredSession)({
      ...tokens,
      expiresAt,
      deviceId,
    }).pipe(Effect.mapError(() => fail("credential-storage")));
    const session = Redacted.make(encoded);
    yield* save(session).pipe(Effect.mapError(() => fail("credential-storage")));
    account = { address, session, save, expiresAt, deviceId };
    state = "signed-in";
    return session;
  });

  const authorize = (address: string, token: string) =>
    send(address, {
      name: "api.authorize",
      path: "/api/authorize",
      method: "POST",
      headers: bearer(token),
    }).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Authorized)),
      Effect.catchTag("SchemaError", () => Effect.fail(invalidReply())),
      Effect.asVoid,
    );

  const checkVersion = Effect.fnUntraced(function* (address: string) {
    const status = yield* send(address, { name: "status", path: "/status", method: "GET" });
    const { serverVersion } = yield* Schema.decodeUnknownEffect(Status)(status).pipe(
      Effect.mapError(invalidReply),
    );
    versionSaid = serverVersion;
    const version = /^(\d+)\.\d+\.\d+(?:$|[-+])/u.exec(serverVersion);
    if (!version) return yield* invalidReply();
    if (Number(version[1]) < 3) return yield* fail("unsupported-version");
  });

  const refresh = Effect.fnUntraced(
    function* (current: NonNullable<typeof account>) {
      const { address, session, save, deviceId } = current;
      const decoded = readSession(session);
      if (Option.isNone(decoded)) return yield* fail("sign-in-required");
      const { refreshToken, username } = decoded.value;
      // A lost response leaves the prior saved token usable during the server's grace period.
      const body = yield* send(address, {
        name: "auth.refresh",
        path: "/auth/refresh",
        method: "POST",
        headers: { "x-refresh-token": refreshToken },
      });
      const { user } = yield* Schema.decodeUnknownEffect(TokenReply)(body).pipe(
        Effect.mapError(invalidReply),
      );
      if (user.username !== username) return yield* invalidReply();
      yield* saveSession(address, user, save, deviceId);
      return user.accessToken;
    },
    Effect.tapError(({ reason }) =>
      Effect.sync(() => {
        if (reason === "sign-in-required") {
          account = undefined;
          state = "sign-in-required";
        }
      }),
    ),
  );

  const refreshWhenDue = Effect.gen(function* () {
    if (!account) return yield* fail("sign-in-required");
    const current = account;
    const now = yield* Clock.currentTimeMillis;
    const wait = Math.min(current.expiresAt - now, 86_400_000);
    if (wait > 0) yield* Effect.sleep(Duration.millis(wait));
    yield* lock.withPermit(
      Effect.gen(function* () {
        const time = yield* Clock.currentTimeMillis;
        if (account === current && current.expiresAt <= time) yield* refresh(current);
      }),
    );
  }).pipe(
    Effect.retry({
      schedule: refreshBackoff,
      while: ({ reason }) => reason !== "sign-in-required",
    }),
    Effect.forever,
  );

  const signedIn = Effect.suspend(() => {
    const tokens = account && Option.getOrUndefined(readSession(account.session));
    return account && tokens
      ? Effect.succeed({
          current: account,
          token: tokens.accessToken,
          owner: `${tokens.username} ${account.address}`,
        })
      : Effect.fail(fail("sign-in-required"));
  });

  /** Asks for something that needs the listener to be signed in, and renews the session if it must. */
  const askFor = (expectedOwner?: string): Ask =>
    Effect.fnUntraced(function* (name, path, body, method) {
      const sending = (address: string, token: string) =>
        send(address, {
          name,
          path,
          method: method ?? (body === undefined ? "GET" : "POST"),
          headers: { ...bearer(token), ...(body === undefined ? {} : json) },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      const { current, token, owner } = yield* signedIn;
      if (expectedOwner !== undefined && owner !== expectedOwner)
        return yield* fail("sign-in-required");
      return yield* sending(current.address, token).pipe(
        Effect.catchIf(
          ({ reason }) => reason === "sign-in-required",
          () =>
            lock
              .withPermit(
                Effect.gen(function* () {
                  const latest = yield* signedIn;
                  // Another account may have signed in, which this was not meant for.
                  if (latest.owner !== owner) return yield* fail("sign-in-required");
                  // Another request can have renewed it while this one waited.
                  return latest.token === token ? yield* refresh(latest.current) : latest.token;
                }),
              )
              .pipe(Effect.flatMap((renewed) => sending(current.address, renewed))),
        ),
      );
    });
  const ask = askFor();
  // Updating Up Next can take several requests. All belong to the account that began the edit.
  const upNext = Effect.map(signedIn, ({ owner }) => audiobookshelfUpNext(askFor(owner)));

  return {
    clockAhead,
    readBooks: readBooks(ask),
    readUpNext: Effect.flatMap(upNext, (list) => list.readUpNext),
    changeUpNext: (...args) => Effect.flatMap(upNext, (list) => list.changeUpNext(...args)),
    readShows: readShows(ask),
    readBooksForHome: readBooksForHome(ask),
    readShowsForHome: readShowsForHome(ask),
    readEpisodeNotes: readEpisodeNotes(ask),
    readAllProgress: readAllProgress(ask),
    readProgress: readProgress(ask),
    saveProgress: saveProgress(ask),
    dismiss: dismiss(ask),
    readAllBookmarks: readAllBookmarks(ask),
    readBookmarks: readBookmarks(ask),
    saveBookmark: saveBookmark(ask),
    removeBookmark: removeBookmark(ask),
    resolveSpoken: resolveSpoken(
      ask,
      Effect.map(signedIn, ({ current }) => current),
    ),
    resolveOriginals: resolveOriginals(
      ask,
      Effect.map(signedIn, ({ current, token }) => ({
        address: current.address,
        headers: bearer(token),
      })),
    ),
    // Pictures need no sign-in, so an address holds none.
    resolveCover: (coverId) =>
      Effect.flatMap(signedIn, ({ current }) => {
        const path = coverPath(coverId);
        return path === undefined
          ? Effect.fail(fail("missing"))
          : Effect.succeed(Redacted.make(current.address + path));
      }),
    libraryChanges: Effect.gen(function* () {
      const { openSocket } = network;
      if (!openSocket) return Stream.never;
      // This renews the session if it must, which the live connection can't.
      yield* ask("api.authorize", "/api/authorize", {});
      const { current, token } = yield* signedIn;
      return yield* watchLibraries(openSocket, current.address, token);
    }),
    maintainSession: refreshWhenDue,
    sessionSaved: lock.withPermit(Effect.void),
    signIn: (address, credentials, save) =>
      lock.withPermit(
        Effect.gen(function* () {
          if (credentials.kind !== "password") return yield* fail("sign-in-required");
          const username = credentials.username.trim();
          const password = Redacted.value(credentials.password);
          if (!username || !password) return yield* fail("sign-in-required");

          yield* checkVersion(address);

          const body = yield* send(address, {
            name: "login",
            path: "/login",
            method: "POST",
            headers: { ...json, "x-return-tokens": "true" },
            body: JSON.stringify({ username, password }),
          });
          const { user } = yield* Schema.decodeUnknownEffect(TokenReply)(body).pipe(
            Effect.mapError(invalidReply),
          );
          return yield* saveSession(address, user, save, yield* makeDeviceId);
        }),
      ),
    restore: (address, session, save) =>
      lock.withPermit(
        Effect.gen(function* () {
          const tokens = readSession(session);
          if (Option.isNone(tokens)) return yield* fail("sign-in-required");
          const { expiresAt, deviceId = yield* makeDeviceId } = tokens.value;
          account = { address, session, save, expiresAt, deviceId };
          state = "signed-in";
        }),
      ),
    accountName: (session) =>
      Option.getOrUndefined(Option.map(readSession(session), (tokens) => tokens.username)),
    serverVersion: () => versionSaid,
    signInState: Effect.sync(() => state),
    checkReachability: lock.withPermit(
      Effect.gen(function* () {
        if (state === "sign-in-required") return yield* fail("sign-in-required");
        if (!account) return;
        const current = account;
        const decoded = readSession(current.session);
        if (Option.isNone(decoded)) return yield* fail("sign-in-required");

        // The public status endpoint can require a proxy sign-in. Only the authenticated check
        // below can tell whether Audiobookshelf rejected this account.
        yield* checkVersion(current.address).pipe(
          Effect.mapError((error) =>
            error.reason === "sign-in-required" ? fail("refused") : error,
          ),
        );
        yield* authorize(current.address, decoded.value.accessToken).pipe(
          Effect.catchIf(
            ({ reason }) => reason === "sign-in-required",
            () =>
              refresh(current).pipe(Effect.flatMap((token) => authorize(current.address, token))),
          ),
        );
      }),
    ),
    disconnect: lock.withPermit(
      Effect.sync(() => {
        account = undefined;
        state = "signed-out";
      }),
    ),
  } satisfies SourceAccountConnection &
    Pick<
      BooksAndShowsSourceService,
      | "libraryChanges"
      | "readBooks"
      | "readShows"
      | "readBooksForHome"
      | "readShowsForHome"
      | "readEpisodeNotes"
      | "readAllProgress"
      | "readProgress"
      | "saveProgress"
      | "dismiss"
      | "readAllBookmarks"
      | "readBookmarks"
      | "saveBookmark"
      | "removeBookmark"
      | "readUpNext"
      | "changeUpNext"
      | "resolveCover"
      | "resolveSpoken"
      | "resolveOriginals"
    >;
});
