import {
  accountWords,
  BooksAndShowsSource,
  deviceNameOf,
  SpokenOnDevice,
  followSourceRetries,
  logCrash,
  makeDiagnostics,
  makeFetchNetwork,
  makeHome,
  makeNotices,
  makeRefresh,
  makeSearch,
  makeSettings,
  noStorage,
  MusicOnDevice,
  MusicSource,
  Player,
  type RunningCore,
  type SourceKind,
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
import { browserName } from "./browser-name.ts";
import { openBrowserCovers, removeBrowserCovers } from "./library/browser-covers.ts";
import { makeWebPlayer } from "./player/web-player.ts";
import { showAppearance } from "./settings/show-appearance.ts";
import { openRunMark } from "./storage/run-mark.ts";

const parse = (address: string) => new URL(address);
const isOnline = () => navigator.onLine;

/** Lasts as long as the page. */
const page = Scope.makeUnsafe();
import.meta.hot?.dispose(() => Effect.runPromise(Scope.close(page, Exit.void)));

/** Keeps what goes wrong, for Settings → Diagnostics. */
export const diagnostics = Effect.runSync(makeDiagnostics);

/** Decides what the strip above the bottom bar shows. */
export const notices = Effect.runSync(Scope.provide(makeNotices, page));

export const settings = Effect.runSync(makeSettings);
settings.state.subscribe(showAppearance);
/** What this browser is called until the listener names it. */
export const defaultDeviceName = browserName(navigator.userAgent);

/** Whether the app runs in this tab, and what runs only while it does. */
export const activeTab = Effect.runSync(
  makeActiveTab(
    (storage) => settings.open.pipe(Effect.provideService(Storage, storage)),
    (storage, tookOver) =>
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
          (address) => new WebSocket(address),
        );
        const navidrome = yield* makeNavidrome(network);
        const audiobookshelf = yield* makeAudiobookshelf(network);
        const persistence = {
          local: storage,
          removeRest: (kind: SourceKind, isRemoved: () => boolean) =>
            Effect.andThen(removeBrowserCovers(kind), diagnostics.forgetSource(kind, isRemoved)),
        };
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
        yield* diagnostics.open(
          storage,
          () => [
            ...accountWords([music.state, spoken.state]),
            deviceNameOf(settings.state.getState(), defaultDeviceName),
          ],
          // Without storage, tabs run side by side, and would take each other's mark for a crash.
          storage === noStorage ? undefined : openRunMark(tookOver),
        );
        const musicLibrary = yield* startMusicLibrary(navidrome, music.state, {
          storage: music.storage,
          openCovers: openBrowserCovers("music"),
          tell: notices.show,
          clearNotice: notices.clear,
          reportPending: music.reportPending,
          reportProblem: music.reportLibraryProblem,
          settings: settings.state,
        });
        const booksAndShows = yield* startBooksAndShows(audiobookshelf, spoken.state, {
          storage: spoken.storage,
          openCovers: openBrowserCovers("books-and-shows"),
          reportProblem: spoken.reportLibraryProblem,
          settings: settings.state,
        });
        const runLibrary = yield* FiberSet.makeRuntime();
        let retryProgress = Effect.void;
        let lookElsewhere = Effect.void;
        let bookmarks: RunningCore["bookmarks"];
        let upNext: RunningCore["upNext"];
        // Side by side, so that neither waits for the other.
        const runNow = Effect.runSyncWith(yield* Effect.context());
        const visibility = () => {
          runNow(diagnostics.setForeground(!document.hidden));
          void runLibrary(musicLibrary.setForeground(!document.hidden));
          void runLibrary(booksAndShows.setForeground(!document.hidden));
          if (bookmarks) void runLibrary(bookmarks.setForeground(!document.hidden));
          if (upNext) void runLibrary(upNext.setForeground(!document.hidden));
          if (document.hidden) return;
          void runLibrary(retryProgress);
          void runLibrary(lookElsewhere);
        };
        const refresh = () => {
          void runLibrary(musicLibrary.refreshEdits);
          void runLibrary(booksAndShows.refresh);
          if (bookmarks) void runLibrary(bookmarks.refresh);
          if (upNext) void runLibrary(upNext.refresh);
          void runLibrary(retryProgress);
          void runLibrary(lookElsewhere);
        };
        const connectionChanged = () => {
          void runLibrary(music.checkAgain);
          void runLibrary(spoken.checkAgain);
        };
        // The browser doesn't wait for anything once the page goes.
        const leave = () => runNow(diagnostics.leave);
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            document.addEventListener("visibilitychange", visibility);
            window.addEventListener("pagehide", leave);
            window.addEventListener("online", connectionChanged);
            window.addEventListener("offline", connectionChanged);
            window.addEventListener("focus", refresh);
            return () => {
              document.removeEventListener("visibilitychange", visibility);
              window.removeEventListener("pagehide", leave);
              window.removeEventListener("online", connectionChanged);
              window.removeEventListener("offline", connectionChanged);
              window.removeEventListener("focus", refresh);
            };
          }),
          (stop) => Effect.sync(stop),
        );
        yield* diagnostics.setForeground(!document.hidden);
        yield* musicLibrary.setForeground(!document.hidden);
        yield* booksAndShows.setForeground(!document.hidden);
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
            storage: music.storage,
            settings: settings.state,
            notices,
            deviceName: () => deviceNameOf(settings.state.getState(), defaultDeviceName),
            ...(musicLibrary.plays ? { plays: musicLibrary.plays } : {}),
            removedTracks: musicLibrary.removedTracks,
          }),
          Effect.provideService(SpokenOnDevice, {
            connection: spoken.state,
            library: booksAndShows,
            refreshProgress: booksAndShows.refresh,
            reportPending: spoken.reportPending,
            storage: spoken.storage,
            settings: settings.state,
            notices,
          }),
        );
        yield* diagnostics.followPlaying(core.state);
        retryProgress = core.commands.booksAndShows.retryProgress;
        ({ lookElsewhere } = core);
        bookmarks = core.bookmarks;
        upNext = core.upNext;
        if (bookmarks) yield* bookmarks.setForeground(!document.hidden);
        if (upNext) yield* upNext.setForeground(!document.hidden);
        const sources = { music, "books-and-shows": spoken };
        yield* followSourceRetries(sources, musicLibrary, booksAndShows, core);
        const libraries = {
          music: musicLibrary,
          books: booksAndShows.books,
          shows: booksAndShows.shows,
        };
        const connections = { music: music.state, spoken: spoken.state };
        return {
          core,
          libraries,
          refresh: makeRefresh(musicLibrary, booksAndShows, core),
          home: makeHome(libraries, core.state, connections),
          search: yield* makeSearch(libraries, connections),
          sources,
          developmentCore: import.meta.env.DEV ? yield* Effect.result(startPretendCore) : undefined,
        };
      }),
    notices.show({ type: "saved-data-damaged" }),
  ).pipe(Scope.provide(page)),
);

export const startApp = () => Effect.runPromise(diagnostics.record(activeTab.open));

/** For a page that couldn't be drawn. */
export const noteCrash = (error: unknown) =>
  void Effect.runPromise(diagnostics.record(logCrash(error)));
