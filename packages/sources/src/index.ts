import { md5 } from "@noble/hashes/legacy.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import {
  Network,
  requestServer,
  SourceFailure,
  type MusicSourceService,
  type SourceAccountConnection,
  type NetworkService,
  type SourceSignIn,
} from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Random from "effect/Random";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import { libraryReply, readLibrary, readScan } from "./navidrome-library.ts";

const Reply = Schema.Struct({
  "subsonic-response": Schema.Struct({
    status: Schema.Literals(["ok", "failed"]),
    type: Schema.Literal("navidrome"),
    serverVersion: Schema.String,
    tokenInfo: Schema.optional(Schema.Struct({ username: Schema.NonEmptyString })),
    error: Schema.optional(Schema.Struct({ code: Schema.Int })),
    ...libraryReply,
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

const form = (params: Readonly<Record<string, string>>) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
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

const request = Effect.fnUntraced(function* (
  address: string,
  endpoint: "getOpenSubsonicExtensions" | "ping" | "tokenInfo" | "search3" | "getScanStatus",
  credentials?: Credentials,
  params: Readonly<Record<string, string>> = {},
) {
  const path = `${address}/rest/${endpoint}`;
  const auth = credentials && (yield* authenticate(credentials));
  const { status, body } = yield* requestServer(
    `navidrome.${endpoint}`,
    auth
      ? {
          url: Redacted.make(path),
          method: "POST",
          headers: Redacted.make({ "Content-Type": "application/x-www-form-urlencoded" }),
          body: Redacted.make(form({ ...client, ...auth, ...params })),
        }
      : { url: Redacted.make(`${path}?${form(client)}`), method: "GET" },
  ).pipe(Effect.mapError(({ reason }) => fail(reason)));
  if (status === 401 || status === 403) {
    return yield* fail(credentials ? "sign-in-required" : "refused");
  }
  if (status >= 500) return yield* fail("server-error");
  if (status !== 200) return yield* fail("invalid-reply");
  const reply = yield* Schema.decodeUnknownEffect(Reply)(body).pipe(
    Effect.mapError(() => fail("invalid-reply")),
  );
  const result = reply["subsonic-response"];
  if (!supported(result.serverVersion)) return yield* fail("unsupported-version");
  if (result.status === "failed") {
    const code = result.error?.code;
    return yield* fail(
      code === 40 || code === 41 || code === 43 || code === 44 || code === 50
        ? "sign-in-required"
        : "server-error",
    );
  }
  return result;
});

/** Connects through Navidrome's public OpenSubsonic endpoints. Library and playback build on this connection. */
export const makeNavidrome = (network: NetworkService) => {
  const send = (...args: Parameters<typeof request>) =>
    request(...args).pipe(Effect.provideService(Network, network));
  return Effect.sync(() => {
    let connected: { readonly address: string; readonly session: Redacted.Redacted } | undefined;
    const signedIn = Effect.suspend(() => {
      const session = connected && Option.getOrUndefined(readSession(connected.session));
      return connected && session
        ? Effect.succeed({ address: connected.address, credentials: session.credentials })
        : Effect.fail(fail("sign-in-required"));
    });
    const ask = (
      endpoint: "search3" | "getScanStatus",
      params?: Readonly<Record<string, string>>,
    ) =>
      Effect.flatMap(signedIn, ({ address, credentials }) =>
        send(address, endpoint, credentials, params),
      );
    return {
      readLibrary: readLibrary(ask),
      readScan: readScan(ask),
      resolveCover: (coverId) =>
        Effect.gen(function* () {
          const { address, credentials } = yield* signedIn;
          const auth = yield* authenticate(credentials);
          const params = form({ ...client, ...auth, id: coverId, size: String(COVER_SIZE) });
          return Redacted.make(`${address}/rest/getCoverArt?${params}`);
        }),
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
      Pick<MusicSourceService, "readLibrary" | "readScan" | "resolveCover">;
  });
};
export { makeAudiobookshelf } from "./audiobookshelf.ts";
