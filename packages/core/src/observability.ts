import * as Effect from "effect/Effect";

/** Supply a fixed operation name. Request data and error messages do not enter this log. */
export function logOperation<A, E, R>(name: string, operation: Effect.Effect<A, E, R>) {
  return operation.pipe(
    Effect.tap(() => Effect.logInfo("completed")),
    Effect.tapError(() => Effect.logInfo("failed")),
    Effect.withLogSpan(name),
    Effect.withSpan(name),
  );
}
