import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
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
}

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

/** Use the platform's fetch and discard all transport and JSON error messages at the boundary. */
export function makeFetchNetwork(
  fetch: FetchRequest,
  classify: (cause: unknown) => NetworkFailure["reason"],
): NetworkService {
  return {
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
