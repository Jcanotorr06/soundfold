import {
  makeFetchNetwork,
  makeNotices,
  makeSettings,
  startMusicLibrary,
  startSourceConnection,
  startPretendCore,
  Storage,
} from "@soundfold/core";
import { makeAudiobookshelf, makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";

import { makeActiveTab } from "./active-tab.ts";
import { openBrowserCovers } from "./library/browser-covers.ts";
import { showAppearance, skipMelting } from "./settings/show-appearance.ts";

const parse = (address: string) => new URL(address);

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
    (storage) =>
      Effect.gen(function* () {
        const network = makeFetchNetwork(
          (address, options) => {
            const controller = new AbortController();
            return {
              response: fetch(address, {
                ...options,
                signal: controller.signal,
                referrerPolicy: "no-referrer",
              }),
              cancel: () => controller.abort(),
            };
          },
          () => (navigator.onLine ? "unreachable" : "offline"),
        );
        const navidrome = yield* makeNavidrome(network);
        const audiobookshelf = yield* makeAudiobookshelf(network);
        const music = yield* startSourceConnection("music", navidrome, parse, { local: storage });
        return {
          musicLibrary: yield* startMusicLibrary(navidrome, music.state, {
            storage,
            openCovers: openBrowserCovers,
          }),
          sources: {
            music,
            "books-and-shows": yield* startSourceConnection(
              "books-and-shows",
              audiobookshelf,
              parse,
              { local: storage },
            ),
          },
          // Starts when its page opens. The finished app leaves it out.
          playerDevelopment:
            import.meta.env.DEV || import.meta.env.MODE === "development-pages"
              ? yield* Effect.promise(() => import("./player/player-development.ts")).pipe(
                  Effect.flatMap(({ startPlayerDevelopment }) => startPlayerDevelopment(navidrome)),
                  Scope.provide(yield* Effect.scope),
                  Effect.cached,
                )
              : undefined,
          developmentCore: import.meta.env.DEV ? yield* Effect.result(startPretendCore) : undefined,
        };
      }),
  ).pipe(Scope.provide(page)),
);

export const startApp = () => Effect.runPromise(activeTab.open);
