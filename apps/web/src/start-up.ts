import { makeNotices, makeSettings, startPretendCore, Storage } from "@soundfold/core";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";

import { makeActiveTab } from "./active-tab.ts";
import { showAppearance, skipMelting } from "./settings/show-appearance.ts";

/** Lasts as long as the page. */
const page = Scope.makeUnsafe();
import.meta.hot?.dispose(() => Effect.runPromise(Scope.close(page, Exit.void)));

/** Decides what the strip above the bottom bar shows. */
export const notices = Effect.runSync(Scope.provide(makeNotices, page));

export const settings = Effect.runSync(makeSettings);
settings.state.subscribe(showAppearance);

/** Whether the app runs in this tab, and what runs only while it does. */
export const activeTab = Effect.runSync(
  makeActiveTab(
    (storage) =>
      settings.open.pipe(
        Effect.provideService(Storage, storage),
        Effect.andThen(Effect.sync(skipMelting)),
      ),
    Effect.gen(function* () {
      return {
        developmentCore: import.meta.env.DEV ? yield* Effect.result(startPretendCore) : undefined,
      };
    }),
  ).pipe(Scope.provide(page)),
);

export const startApp = () => Effect.runPromise(activeTab.open);
