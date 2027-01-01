import { logOperation, noStorage, type StorageService } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { createStore } from "zustand/vanilla";

import { openBrowserStorage, readBrowserStorage } from "./storage/browser-storage.ts";

const NAME = "soundfold";
/** The browser can still be releasing a closing tab's lock when the next one opens. */
const CLOSE_GRACE_MS = 200;

interface Turn {
  /** Waits until another tab takes over. */
  readonly lost: Effect.Effect<void>;
  readonly release: () => void;
}

/** Takes a lock that only one tab can hold. */
const takeLock = (name: string, options: LockOptions) =>
  Effect.callback<Turn | "elsewhere" | "refused">((resume) => {
    const lost = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    // It ends here when the browser refuses, and also when another tab steals the lock later.
    const end = (error: unknown) => {
      lost.resolve();
      const occupied = options.signal?.aborted && error === options.signal.reason;
      resume(Effect.succeed(occupied ? "elsewhere" : "refused"));
    };
    // Browsers have locks only on localhost and over HTTPS. Elsewhere this throws.
    try {
      navigator.locks
        .request(name, options, (lock) => {
          if (lock === null) {
            resume(Effect.succeed("elsewhere"));
            return undefined;
          }
          resume(
            Effect.succeed({ lost: Effect.promise(() => lost.promise), release: released.resolve }),
          );
          return released.promise;
        })
        .catch(end);
    } catch (error) {
      end(error);
    }
  });

type Tab<Running> =
  | { readonly status: "starting" }
  | {
      readonly status: "elsewhere";
      /** Whether the app ran here until another tab took over. */
      readonly wasHere: boolean;
    }
  | {
      readonly status: "active";
      /** Whether the listener asked for it here, instead of just opening the app. */
      readonly tookOver: boolean;
      readonly running: Running;
    };

/**
 * Runs the app in one tab at a time, because only one may use what is stored. `prepare` runs in every
 * tab, and can only read what is stored when the app is open in another one. `start` runs when it is
 * this tab's turn, and hears whether the app was still open in another tab. Its scope closes when another
 * tab takes over. When the browser refuses storage,
 * tabs can't disturb each other, so each one runs without it.
 */
export const makeActiveTab = Effect.fnUntraced(function* <Running>(
  prepare: (storage: StorageService) => Effect.Effect<void>,
  start: (storage: StorageService, tookOver: boolean) => Effect.Effect<Running, never, Scope.Scope>,
  /** Runs if the browser has lost what only this device had. */
  tellLost: Effect.Effect<void>,
) {
  const page = yield* Effect.scope;
  const store = createStore<Tab<Running>>(() => ({ status: "starting" }));
  const changing = yield* Semaphore.make(1);

  const stop = (turn: Scope.Closeable, wasHere: boolean) =>
    Effect.andThen(
      Scope.close(turn, Exit.void),
      Effect.sync(() => store.setState({ status: "elsewhere", wasHere }, true)),
    );

  /** Gets this tab's turn, and the storage that goes with it. */
  const getTurn = Effect.fnUntraced(function* (steal: boolean, scope: Scope.Closeable) {
    // One tab at a time. The last to get its turn must also be the last to say so in the database.
    const others = yield* takeLock(`${NAME}-turns`, {});
    if (typeof others === "object") yield* Effect.addFinalizer(() => Effect.sync(others.release));

    let turn = yield* takeLock(NAME, { ifAvailable: true });
    const tookOver = steal && turn === "elsewhere";
    if (tookOver) turn = yield* takeLock(NAME, { steal });
    // Start the grace period only after finding a holder. A busy browser can take longer to
    // answer even when the lock is free.
    if (turn === "elsewhere") {
      turn = yield* takeLock(NAME, { signal: AbortSignal.timeout(CLOSE_GRACE_MS) });
    }
    if (turn === "refused") return { storage: noStorage, turn: undefined, tookOver };
    if (turn !== "elsewhere") yield* Scope.addFinalizer(scope, Effect.sync(turn.release));
    const open =
      turn === "elsewhere" ? readBrowserStorage(NAME) : openBrowserStorage(NAME, tellLost);
    const storage = yield* open.pipe(
      Scope.provide(scope),
      Effect.orElseSucceed(() => noStorage),
    );
    return { storage, turn, tookOver };
  }, Effect.scoped);

  const take = (steal: boolean) =>
    Effect.gen(function* () {
      if (store.getState().status === "active") return;
      const scope = yield* Scope.fork(page);
      const { storage, turn, tookOver } = yield* getTurn(steal, scope);
      yield* prepare(storage);
      if (turn === "elsewhere") return yield* stop(scope, false);

      const running = yield* Scope.provide(start(storage, tookOver), scope);
      store.setState({ status: "active", tookOver: steal, running }, true);
      if (turn) {
        yield* turn.lost.pipe(
          Effect.andThen(changing.withPermit(stop(scope, true))),
          Effect.forkIn(page),
        );
      }
    }).pipe((taking) => changing.withPermit(taking));

  return {
    state: { getState: store.getState, subscribe: store.subscribe },
    /** Starts here unless another tab is in use. */
    open: logOperation("command.tab.open", take(false)),
    /** Stops the other tab, and starts here. */
    takeOver: logOperation("command.tab.take-over", take(true)),
  };
});
