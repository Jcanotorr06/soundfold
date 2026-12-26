import { makeNotices, startPretendCore } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";

/** Decides what the strip above the bottom bar shows. It lasts as long as the page. */
export const notices = Effect.runSync(Scope.provide(makeNotices, Scope.makeUnsafe()));

function startDevelopmentCore() {
  const scope = Scope.makeUnsafe();
  import.meta.hot?.dispose(() => Effect.runPromise(Scope.close(scope, Exit.void)));
  return Effect.runPromise(
    Scope.provide(startPretendCore, scope).pipe(
      Effect.onError((cause) => Scope.close(scope, Exit.failCause(cause))),
      Effect.result,
    ),
  );
}

export const developmentCore = import.meta.env.DEV ? startDevelopmentCore() : undefined;
