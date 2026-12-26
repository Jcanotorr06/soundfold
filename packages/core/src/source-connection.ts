import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { createStore } from "zustand/vanilla";
import { logOperation } from "./observability.ts";
import { SourceFailure, type SourceAccountConnection, type SourceSignIn } from "./sources.ts";
import {
  noStorage,
  SecureStorageFailure,
  Storage,
  type SecureStorageService,
  type StorageService,
  type SourceKind,
} from "./storage.ts";
import { openStoredData } from "./stored-data.ts";

const AddressRecord = Schema.Struct({ address: Schema.String, username: Schema.String });
const BrowserRecord = Schema.fromJsonString(AddressRecord);
const DeviceRecord = Schema.fromJsonString(
  Schema.Struct({ ...AddressRecord.fields, session: Schema.String }),
);
type SourceDetails = typeof AddressRecord.Type;

type ParseAddress = (address: string) => {
  readonly protocol: string;
  readonly hostname: string;
  readonly username: string;
  readonly password: string;
  readonly href: string;
};

function sourceAddress(raw: string, parse: ParseAddress) {
  const address = raw.trim();
  if (!/^https?:\/\//iu.test(address) || /[?#\\@\s]/u.test(address)) {
    return Effect.fail(new SourceFailure({ reason: "invalid-address" }));
  }
  return Effect.try({
    try: () => parse(address),
    catch: () => new SourceFailure({ reason: "invalid-address" }),
  }).pipe(
    Effect.flatMap(({ protocol, hostname, username, password, href }) =>
      hostname && !username && !password && (protocol === "http:" || protocol === "https:")
        ? Effect.succeed({ address: href.replace(/\/+$/u, ""), cleartext: protocol === "http:" })
        : Effect.fail(new SourceFailure({ reason: "invalid-address" })),
    ),
  );
}

/** Runs in the app's scope, or the browser tab's turn. Secrets only enter secure storage. */
export const startSourceConnection = Effect.fnUntraced(function* (
  kind: SourceKind,
  source: SourceAccountConnection,
  parse: ParseAddress,
  persistence: { readonly local: StorageService } | { readonly device: SecureStorageService },
) {
  const scope = yield* Effect.scope;
  const record = {
    area: "settings",
    key: kind === "music" ? "navidrome" : "audiobookshelf",
  } as const;
  const lock = yield* Semaphore.make(1);
  const store = createStore<{
    readonly source?: SourceDetails | undefined;
    readonly remembered?: SourceDetails;
    readonly storageUnavailable: boolean;
  }>(() => ({ storageUnavailable: false }));
  yield* Effect.addFinalizer(() => Effect.ignore(source.disconnect));

  const local =
    "local" in persistence
      ? yield* openStoredData().pipe(
          Effect.provideService(Storage, persistence.local),
          Effect.orElseSucceed(() => noStorage),
        )
      : undefined;
  const saveOnDevice = (
    device: SecureStorageService,
    details: SourceDetails,
    session: Redacted.Redacted,
  ) =>
    Schema.encodeEffect(DeviceRecord)({ ...details, session: Redacted.value(session) }).pipe(
      Effect.mapError(() => new SecureStorageFailure({ reason: "unavailable" })),
      Effect.flatMap((stored) => device.write(kind, Redacted.make(stored))),
    );

  if (local) {
    const saved = yield* Effect.option(local.read(record));
    const decoded = Schema.decodeUnknownOption(BrowserRecord)(Option.getOrUndefined(saved));
    if (Option.isSome(decoded)) store.setState({ remembered: decoded.value });
  } else if ("device" in persistence) {
    const saved = yield* Effect.option(persistence.device.read(kind));
    if (Option.isNone(saved)) store.setState({ storageUnavailable: true });
    const credential = Option.getOrUndefined(saved);
    if (credential) {
      const decoded = Schema.decodeOption(DeviceRecord)(Redacted.value(credential));
      if (Option.isSome(decoded)) {
        const { address, username, session } = decoded.value;
        const details = { address, username };
        const { device } = persistence;
        const restored = yield* Effect.option(
          source.restore(address, Redacted.make(session), (next) =>
            saveOnDevice(device, details, next),
          ),
        );
        if (Option.isSome(restored)) {
          store.setState({ source: details, remembered: details });
          if (kind === "books-and-shows") {
            yield* source.checkReachability.pipe(
              Effect.catch((error) =>
                Effect.sync(() => {
                  if (error.reason === "sign-in-required") {
                    store.setState({ source: undefined, remembered: details });
                  }
                }),
              ),
              Effect.forkIn(scope),
            );
          }
        } else store.setState({ remembered: details });
      }
    }
  }

  const signIn = (raw: string, credentials: SourceSignIn, confirmedAddress?: string) =>
    logOperation(
      "command.sources.sign-in",
      lock.withPermit(
        Effect.gen(function* () {
          if (store.getState().source) return;
          const { address, cleartext } = yield* sourceAddress(raw, parse);
          if (cleartext && raw !== confirmedAddress) {
            return yield* new SourceFailure({ reason: "http-confirmation-required" });
          }
          let details: SourceDetails | undefined;
          let saved = true;
          yield* source.signIn(address, credentials, (session) =>
            Effect.gen(function* () {
              const username = source.accountName(session);
              if (!username) return yield* new SecureStorageFailure({ reason: "unavailable" });
              details = { address, username };
              if ("device" in persistence) {
                yield* saveOnDevice(persistence.device, details, session);
              } else if (local) {
                const value = yield* Schema.encodeEffect(BrowserRecord)(details).pipe(Effect.orDie);
                saved = Option.isSome(yield* Effect.option(local.write([{ ...record, value }])));
              }
            }),
          );
          if (details) store.setState({ source: details, storageUnavailable: !saved });
        }),
      ),
    ).pipe(
      Effect.forkIn(scope),
      Effect.flatMap(Fiber.join),
      Effect.catchCauseIf(Cause.hasInterruptsOnly, () =>
        Effect.fail(new SourceFailure({ reason: "unreachable" })),
      ),
    );

  return { state: { subscribe: store.subscribe, getState: store.getState }, signIn };
});

export type SourceConnectionState = Effect.Success<ReturnType<typeof startSourceConnection>>;
export type SourceConnections = Readonly<Record<SourceKind, SourceConnectionState>>;
