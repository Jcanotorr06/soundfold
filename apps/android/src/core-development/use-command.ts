import * as Effect from "effect/Effect";

export function useCommand() {
  return <A, E>(command: Effect.Effect<A, E>) => Effect.runPromise(Effect.result(command));
}
