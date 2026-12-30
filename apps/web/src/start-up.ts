import {
  BooksAndShowsSource,
  SpokenOnDevice,
  makeFetchNetwork,
  makeHome,
  makeNotices,
  makeSettings,
  MusicOnDevice,
  MusicSource,
  Player,
  type RunningCore,
  startBooksAndShows,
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
const isOnline = () => navigator.onLine;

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
        const persistence = { local: storage };
        const music = yield* startSourceConnection(
          "music",
          navidrome,
          parse,
          persistence,
          isOnline,
        );
        const spoken = yield* startSourceConnection(
          "books-and-shows",
          audiobookshelf,
          parse,
          persistence,
          isOnline,
        );
        const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
          storage,
          openCovers: openBrowserCovers("covers"),
          tell: notices.show,
          clearNotice: notices.clear,
          reportPending: music.reportPending,
        });
        const booksAndShows = yield* startBooksAndShows(audiobookshelf, spoken.state, {
          storage,
          openCovers: openBrowserCovers("book-covers"),
        });
        const runLibrary = yield* FiberSet.makeRuntime();
        let retryProgress = Effect.void;
        let bookmarks: RunningCore["bookmarks"];
        let upNext: RunningCore["upNext"];
        // Side by side, so that neither waits for the other.
        const visibility = () => {
          void runLibrary(musicLibrary.setForeground(!document.hidden));
          void runLibrary(booksAndShows.setForeground(!document.hidden));
          if (bookmarks) void runLibrary(bookmarks.setForeground(!document.hidden));
          if (upNext) void runLibrary(upNext.setForeground(!document.hidden));
          if (!document.hidden) void runLibrary(retryProgress);
        };
        const refresh = () => {
          void runLibrary(musicLibrary.refreshEdits);
          void runLibrary(booksAndShows.refresh);
          if (bookmarks) void runLibrary(bookmarks.refresh);
          if (upNext) void runLibrary(upNext.refresh);
          void runLibrary(retryProgress);
        };
        const connectionChanged = () => {
          void runLibrary(music.retry);
          void runLibrary(spoken.retry);
        };
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            document.addEventListener("visibilitychange", visibility);
            window.addEventListener("online", connectionChanged);
            window.addEventListener("online", refresh);
            window.addEventListener("offline", connectionChanged);
            window.addEventListener("focus", refresh);
            const stopMusic = music.onRecovery(() => {
              void runLibrary(musicLibrary.retryLibrary);
              void runLibrary(musicLibrary.refreshEdits);
            });
            const stopSpoken = spoken.onRecovery(() => {
              void runLibrary(booksAndShows.retryLibraries);
              void runLibrary(booksAndShows.refresh);
              if (bookmarks) void runLibrary(bookmarks.refresh);
              if (upNext) void runLibrary(upNext.refresh);
              void runLibrary(retryProgress);
            });
            return () => {
              document.removeEventListener("visibilitychange", visibility);
              window.removeEventListener("online", connectionChanged);
              window.removeEventListener("online", refresh);
              window.removeEventListener("offline", connectionChanged);
              window.removeEventListener("focus", refresh);
              stopMusic();
              stopSpoken();
            };
          }),
          (stop) => Effect.sync(stop),
        );
        yield* musicLibrary.setForeground(!document.hidden);
        const player = yield* makeWebPlayer;
        const run = Effect.runForkWith(yield* Effect.context<Scope.Scope>());
        const setVolume = ({ volume }: { readonly volume: number }) =>
          void run(Effect.ignore(player.setVolume(volume)));
        setVolume(settings.state.getState());
        yield* Effect.acquireRelease(
          Effect.sync(() => settings.state.subscribe(setVolume)),
          (unsubscribe) => Effect.sync(unsubscribe),
        );
        const core = yield* startCore.pipe(
          Effect.provideService(Player, player),
          Effect.provideService(MusicSource, navidrome),
          Effect.provideService(BooksAndShowsSource, audiobookshelf),
          Effect.provideService(MusicOnDevice, {
            connection: music.state,
            covers: musicLibrary.covers,
            storage,
            settings: settings.state,
            notices,
            ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
          }),
          Effect.provideService(SpokenOnDevice, {
            connection: spoken.state,
            library: booksAndShows,
            refreshProgress: booksAndShows.refresh,
            reportPending: spoken.reportPending,
            storage,
            settings: settings.state,
            notices,
          }),
        );
        retryProgress = core.commands.booksAndShows.retryProgress;
        bookmarks = core.bookmarks;
        upNext = core.upNext;
        if (bookmarks) yield* bookmarks.setForeground(!document.hidden);
        if (upNext) yield* upNext.setForeground(!document.hidden);
        return {
          core,
          libraries: {
            music: musicLibrary,
            books: booksAndShows.books,
            shows: booksAndShows.shows,
          },
          home: makeHome(
            { music: musicLibrary, books: booksAndShows.books, shows: booksAndShows.shows },
            core.state,
            { music: music.state, spoken: spoken.state },
          ),
          sources: { music, "books-and-shows": spoken },
          developmentCore: import.meta.env.DEV ? yield* Effect.result(startPretendCore) : undefined,
        };
      }),
  ).pipe(Scope.provide(page)),
);

export const startApp = () => Effect.runPromise(activeTab.open);
