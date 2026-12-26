import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { logOperation } from "./observability.ts";

export class NetworkFailure extends Data.TaggedError("NetworkFailure")<{
  readonly reason: "offline" | "unreachable" | "untrusted-certificate";
}> {}

export type NetworkRequest = {
  readonly url: Redacted.Redacted;
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly headers?: Redacted.Redacted<Readonly<Record<string, string>>>;
  readonly body?: Redacted.Redacted;
};

export interface NetworkService {
  readonly fetch: (request: NetworkRequest) => Effect.Effect<
    {
      readonly status: number;
      readonly body: unknown;
    },
    NetworkFailure
  >;
}

export const Network = Context.Service<NetworkService>("@soundfold/core/Network");

/** The caller supplies a static operation name and decodes the response with Schema. */
export const requestServer = (name: string, request: NetworkRequest) =>
  logOperation(
    `server.${name}`,
    Network.use((network) => network.fetch(request)),
  );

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
      Effect.callback<{ readonly status: number; readonly body: unknown }, NetworkFailure>(
        (resume) => {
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
              if (status !== 200) {
                cancel();
                resume(Effect.succeed({ status, body: undefined }));
                return;
              }
              void reply.json().then(
                (body) => resume(Effect.succeed({ status, body })),
                () => resume(Effect.succeed({ status, body: undefined })),
              );
            },
            (cause) => resume(Effect.fail(new NetworkFailure({ reason: classify(cause) }))),
          );
          return Effect.sync(cancel);
        },
      ).pipe(
        Effect.timeoutOrElse({
          duration: "15 seconds",
          orElse: () => Effect.fail(new NetworkFailure({ reason: "unreachable" })),
        }),
      ),
  };
}
