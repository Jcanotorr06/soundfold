import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Redacted from "effect/Redacted";
import type * as Scope from "effect/Scope";
import { logOperation } from "./observability.ts";
import { SourceFailure } from "./sources.ts";

export class NetworkFailure extends Data.TaggedError("NetworkFailure")<{
  readonly reason: "offline" | "unreachable" | "untrusted-certificate";
}> {}

export type NetworkRequest = {
  readonly url: Redacted.Redacted;
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly headers?: Redacted.Redacted<Readonly<Record<string, string>>>;
  readonly body?: Redacted.Redacted;
};

/** @public */
export type ServerReply = {
  readonly status: number;
  readonly body: unknown;
  /** When it was sent, by the server's clock. A browser hides that from a page of another address. */
  readonly sentAt?: number;
};

export interface NetworkService {
  readonly fetch: (request: NetworkRequest) => Effect.Effect<ServerReply, NetworkFailure>;
  /** Opens a WebSocket until its scope ends. Without this, a Source's live events never come. */
  readonly openSocket?: (
    url: Redacted.Redacted,
  ) => Effect.Effect<ServerSocket, NetworkFailure, Scope.Scope>;
}

export type ServerSocket = {
  /** The next message, in order. It fails once the connection is gone. */
  readonly receive: Effect.Effect<string, NetworkFailure>;
  readonly send: (message: string) => Effect.Effect<void>;
};

export const Network = Context.Service<NetworkService>("@soundfold/core/Network");

/**
 * The caller supplies a static operation name, and says what the reply means. Both a server that can't be
 * reached and a reply that `read` rejects go into the diagnostics record.
 */
export const requestServer = <A>(
  name: string,
  request: NetworkRequest,
  read: (reply: ServerReply) => Effect.Effect<A, SourceFailure>,
) =>
  Effect.suspend(() => {
    let status: number | undefined;
    return logOperation(
      `server.${name}`,
      Network.use((network) => network.fetch(request)).pipe(
        Effect.mapError(({ reason }) => new SourceFailure({ reason })),
        Effect.tap((reply) =>
          Effect.sync(() => {
            ({ status } = reply);
          }),
        ),
        Effect.flatMap(read),
      ),
      () => ({ status }),
    );
  });

type FetchRequest = (
  address: string,
  options: {
    readonly method: NetworkRequest["method"];
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly redirect: "error";
    readonly credentials: "omit";
    readonly cache: "no-store";
  },
) => {
  readonly response: PromiseLike<{
    readonly status: number;
    readonly headers: { readonly get: (name: string) => string | null };
    readonly json: () => PromiseLike<unknown>;
  }>;
  readonly cancel: () => void;
};

/** What is needed of the platform's WebSocket. */
type PlatformSocket = {
  addEventListener(type: "message" | "close" | "error", heard: (event: object) => void): void;
  send(message: string): void;
  close(): void;
};

const openSocketWith =
  (
    open: (address: string) => PlatformSocket,
    classify: (cause: unknown) => NetworkFailure["reason"],
  ): NonNullable<NetworkService["openSocket"]> =>
  (url) =>
    Effect.gen(function* () {
      const messages = yield* Queue.unbounded<string, NetworkFailure>();
      const failed = (cause: unknown) => new NetworkFailure({ reason: classify(cause) });
      const socket = yield* Effect.acquireRelease(
        Effect.try({ try: () => open(Redacted.value(url)), catch: failed }),
        (opened) => Effect.sync(() => opened.close()),
      );
      const gone = (event: object) =>
        void Queue.failCauseUnsafe(messages, Cause.fail(failed(event)));
      socket.addEventListener("message", (event) => {
        if ("data" in event && typeof event.data === "string")
          Queue.offerUnsafe(messages, event.data);
      });
      socket.addEventListener("close", gone);
      socket.addEventListener("error", gone);
      return {
        receive: Queue.take(messages),
        send: (message) =>
          Effect.ignore(Effect.try({ try: () => socket.send(message), catch: failed })),
      };
    });

/** Use the platform's fetch and discard all transport and JSON error messages at the boundary. */
export function makeFetchNetwork(
  fetch: FetchRequest,
  classify: (cause: unknown) => NetworkFailure["reason"],
  openSocket?: (address: string) => PlatformSocket,
): NetworkService {
  return {
    ...(openSocket && { openSocket: openSocketWith(openSocket, classify) }),
    fetch: (request) =>
      Effect.callback<ServerReply, NetworkFailure>((resume) => {
        const { response, cancel } = fetch(Redacted.value(request.url), {
          method: request.method,
          ...(request.headers ? { headers: Redacted.value(request.headers) } : {}),
          ...(request.body ? { body: Redacted.value(request.body) } : {}),
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
        });
        void response.then(
          (reply) => {
            const { status } = reply;
            const sentAt = Date.parse(reply.headers.get("date") ?? "");
            const answer = (body: unknown) =>
              resume(Effect.succeed({ status, body, ...(Number.isNaN(sentAt) ? {} : { sentAt }) }));
            if (status !== 200) {
              cancel();
              answer(undefined);
              return;
            }
            void reply.json().then(answer, () => answer(undefined));
          },
          (cause) => resume(Effect.fail(new NetworkFailure({ reason: classify(cause) }))),
        );
        return Effect.sync(cancel);
      }).pipe(
        Effect.timeoutOrElse({
          duration: "15 seconds",
          orElse: () => Effect.fail(new NetworkFailure({ reason: "unreachable" })),
        }),
      ),
  };
}
