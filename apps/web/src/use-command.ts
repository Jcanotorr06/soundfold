import * as Effect from "effect/Effect";

/** Runs a command, until the signal says that nobody needs its result any more. */
const run = <A, E>(command: Effect.Effect<A, E>, signal?: AbortSignal) =>
  Effect.runPromise(Effect.result(command), signal && { signal });

/** Gives the same function every time, so that an effect can depend on it. */
export const useCommand = () => run;
