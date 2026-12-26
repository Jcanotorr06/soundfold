import {
  Network,
  requestServer,
  SourceFailure,
  type NetworkService,
  type SaveSourceSession,
  type SignInState,
  type SourceAccountConnection,
  type SourceSession,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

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
const StoredSession = Schema.fromJsonString(Account);
const readSession = (session: SourceSession) =>
  Schema.decodeOption(StoredSession)(Redacted.value(session));

const fail = (reason: SourceFailure["reason"]) => new SourceFailure({ reason });
const invalidReply = () => fail("invalid-reply");

const request = Effect.fnUntraced(function* (
  address: string,
  endpoint: "/status" | "/login" | "/auth/refresh" | "/api/authorize",
  headers?: Readonly<Record<string, string>>,
  body?: string,
) {
  const reply = yield* requestServer(`audiobookshelf${endpoint.replaceAll("/", ".")}`, {
    url: Redacted.make(address + endpoint),
    method: endpoint === "/status" ? "GET" : "POST",
    ...(headers ? { headers: Redacted.make(headers) } : {}),
    ...(body ? { body: Redacted.make(body) } : {}),
  }).pipe(Effect.mapError(({ reason }) => fail(reason)));
  if (reply.status === 401) return yield* fail("sign-in-required");
  if (reply.status === 403 || reply.status === 429) return yield* fail("refused");
  if (reply.status >= 500) return yield* fail("server-error");
  if (reply.status !== 200) return yield* invalidReply();
  return reply.body;
});

/** Audiobookshelf's local-account connection. Library and playback use this session. */
export const makeAudiobookshelf = Effect.fnUntraced(function* (network: NetworkService) {
  const lock = yield* Semaphore.make(1);
  const send = (...args: Parameters<typeof request>) =>
    request(...args).pipe(Effect.provideService(Network, network));

  let account:
    | {
        readonly address: string;
        readonly session: SourceSession;
        readonly save: SaveSourceSession;
      }
    | undefined;
  let state: SignInState = "signed-out";

  const saveSession = Effect.fnUntraced(
    function* (address: string, tokens: typeof Account.Type, save: SaveSourceSession) {
      const encoded = yield* Schema.encodeEffect(StoredSession)(tokens);
      const session = Redacted.make(encoded);
      yield* save(session);
      account = { address, session, save };
      state = "signed-in";
      return session;
    },
    Effect.mapError(() => fail("credential-storage")),
  );

  const authorize = (address: string, token: string) =>
    send(address, "/api/authorize", { Authorization: `Bearer ${token}` }).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Authorized)),
      Effect.catchTag("SchemaError", () => Effect.fail(invalidReply())),
      Effect.asVoid,
    );

  return {
    signIn: (address, credentials, save) =>
      lock.withPermit(
        Effect.gen(function* () {
          if (credentials.kind !== "password") return yield* fail("sign-in-required");
          const username = credentials.username.trim();
          const password = Redacted.value(credentials.password);
          if (!username || !password) return yield* fail("sign-in-required");

          const status = yield* send(address, "/status");
          const { serverVersion } = yield* Schema.decodeUnknownEffect(Status)(status).pipe(
            Effect.mapError(invalidReply),
          );
          const version = /^(\d+)\.\d+\.\d+(?:$|[-+])/u.exec(serverVersion);
          if (!version) return yield* invalidReply();
          if (Number(version[1]) < 3) return yield* fail("unsupported-version");

          const body = yield* send(
            address,
            "/login",
            { "Content-Type": "application/json", "x-return-tokens": "true" },
            JSON.stringify({ username, password }),
          );
          const { user } = yield* Schema.decodeUnknownEffect(TokenReply)(body).pipe(
            Effect.mapError(invalidReply),
          );
          return yield* saveSession(address, user, save);
        }),
      ),
    restore: (address, session, save) =>
      lock.withPermit(
        Effect.suspend(() => {
          if (Option.isNone(readSession(session))) return Effect.fail(fail("sign-in-required"));
          account = { address, session, save };
          state = "signed-in";
          return Effect.void;
        }),
      ),
    accountName: (session) =>
      Option.getOrUndefined(Option.map(readSession(session), (tokens) => tokens.username)),
    signInState: Effect.sync(() => state),
    checkReachability: lock.withPermit(
      Effect.gen(function* () {
        if (state === "sign-in-required") return yield* fail("sign-in-required");
        if (!account) return;
        const { address, session, save } = account;
        const decoded = readSession(session);
        if (Option.isNone(decoded)) return yield* fail("sign-in-required");

        const { accessToken, refreshToken, username } = decoded.value;
        yield* authorize(address, accessToken).pipe(
          Effect.catchIf(
            ({ reason }) => reason === "sign-in-required",
            () =>
              Effect.gen(function* () {
                // A lost response leaves the prior saved token usable during the server's grace period.
                const body = yield* send(address, "/auth/refresh", {
                  "x-refresh-token": refreshToken,
                });
                const { user } = yield* Schema.decodeUnknownEffect(TokenReply)(body).pipe(
                  Effect.mapError(invalidReply),
                );
                if (user.username !== username) return yield* invalidReply();
                yield* saveSession(address, user, save);
                yield* authorize(address, user.accessToken);
              }),
          ),
          Effect.tapError(({ reason }) =>
            Effect.sync(() => {
              if (reason === "sign-in-required") {
                account = undefined;
                state = "sign-in-required";
              }
            }),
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
  } satisfies SourceAccountConnection;
});
