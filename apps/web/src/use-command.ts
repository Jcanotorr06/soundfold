import * as Effect from "effect/Effect";

import { diagnostics } from "./start-up.ts";

/** Runs a command, whose problems go into the diagnostics record, until the signal says that nobody needs its result any more. */
const run = <A, E>(command: Effect.Effect<A, E>, signal?: AbortSignal) =>
  Effect.runPromise(Effect.result(diagnostics.record(command)), signal && { signal });

/** Gives the same function every time, so that an effect can depend on it. */
export const useCommand = () => run;
