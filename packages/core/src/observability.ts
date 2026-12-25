import * as Effect from "effect/Effect";

/** Supply a fixed operation name. Request data and error messages do not enter this log. */
export function logOperation<A, E, R>(name: string, operation: Effect.Effect<A, E, R>) {
  return Effect.logDebug("started").pipe(
    Effect.andThen(operation),
    Effect.tap(() => Effect.logDebug("completed")),
    Effect.tapError(() => Effect.logDebug("failed")),
    Effect.withLogSpan(name),
    Effect.withSpan(name),
  );
}
