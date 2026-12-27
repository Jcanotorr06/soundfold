import {
  makeFetchNetwork,
  makeNotices,
  makeSettings,
  MusicOnDevice,
  MusicSource,
  Player,
  startCore,
  startMusicLibrary,
  startSourceConnection,
  startPretendCore,
  Storage,
} from "@soundfold/core";
import { makeAudiobookshelf, makeNavidrome } from "@soundfold/sources";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FiberSet from "effect/FiberSet";
import * as Scope from "effect/Scope";

import { makeActiveTab } from "./active-tab.ts";
import { openBrowserCovers } from "./library/browser-covers.ts";
import { makeWebPlayer } from "./player/web-player.ts";
import { showAppearance } from "./settings/show-appearance.ts";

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
    (storage) => settings.open.pipe(Effect.provideService(Storage, storage)),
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
        const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
          storage,
          openCovers: openBrowserCovers,
          tell: notices.show,
        });
        const favourites = musicLibrary.favourites;
        if (favourites) {
          const run = yield* FiberSet.makeRuntime();
          const refreshPlays = musicLibrary.plays?.refresh ?? Effect.void;
          const visibility = () =>
            void run(
              favourites
                .setForeground(!document.hidden)
                .pipe(Effect.andThen(document.hidden ? Effect.void : refreshPlays)),
            );
          const online = () => void run(favourites.refresh.pipe(Effect.andThen(refreshPlays)));
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              document.addEventListener("visibilitychange", visibility);
              window.addEventListener("online", online);
              window.addEventListener("focus", online);
            }),
            () =>
              Effect.sync(() => {
                document.removeEventListener("visibilitychange", visibility);
                window.removeEventListener("online", online);
                window.removeEventListener("focus", online);
              }),
          );
          yield* favourites.setForeground(!document.hidden);
        }
        const player = yield* makeWebPlayer;
        const run = Effect.runForkWith(yield* Effect.context<Scope.Scope>());
        const setVolume = ({ volume }: { readonly volume: number }) =>
          void run(Effect.ignore(player.setVolume(volume)));
        setVolume(settings.state.getState());
        yield* Effect.acquireRelease(
          Effect.sync(() => settings.state.subscribe(setVolume)),
          (unsubscribe) => Effect.sync(unsubscribe),
        );
        return {
          core: yield* startCore.pipe(
            Effect.provideService(Player, player),
            Effect.provideService(MusicSource, navidrome),
            Effect.provideService(MusicOnDevice, {
              connection: music.state,
              covers: musicLibrary.covers,
              storage,
              ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
            }),
          ),
          musicLibrary,
          sources: {
            music,
            "books-and-shows": yield* startSourceConnection(
              "books-and-shows",
              audiobookshelf,
              parse,
              { local: storage },
            ),
          },
          developmentCore: import.meta.env.DEV ? yield* Effect.result(startPretendCore) : undefined,
        };
      }),
  ).pipe(Scope.provide(page)),
);

export const startApp = () => Effect.runPromise(activeTab.open);
