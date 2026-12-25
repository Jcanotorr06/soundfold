import * as Context from "effect/Context";
import * as Data from "effect/Data";
import type * as Effect from "effect/Effect";
import type * as Redacted from "effect/Redacted";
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
