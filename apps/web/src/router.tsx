import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { logCrash } from "@soundfold/core";
import * as Effect from "effect/Effect";

import { AlbumPage } from "./library/album-page.tsx";
import { AuthorPage, CollectionPage, SeriesPage } from "./library/book-group-pages.tsx";
import { BookPage } from "./library/book-page.tsx";
import { EpisodePage } from "./library/episode-page.tsx";
import { ArtistPage, GenrePage } from "./library/group-pages.tsx";
import { LibraryPage } from "./library/library-page.tsx";
import {
  type LibrarySearch,
  librarySearch,
  type PlaylistSearch,
  playlistSearch,
  type ShowSearch,
  showSearch,
} from "./library/library-search.ts";
import { PlaylistPage } from "./library/playlist-page.tsx";
import { ShowPage } from "./library/show-page.tsx";
import { PlayerPage } from "./player/player-page.tsx";
import { SearchPage } from "./search/search-page.tsx";
import { AboutPage } from "./settings/about-page.tsx";
import { DiagnosticsPage } from "./settings/diagnostics-page.tsx";
import { SettingsPage } from "./settings/settings-page.tsx";
import { AppFrame } from "./shell/app-frame.tsx";
import { HomePage } from "./shell/home-page.tsx";
import { CrashedPage } from "./shell/crashed-page.tsx";
import { NotFoundPage } from "./shell/not-found-page.tsx";
import { diagnostics } from "./start-up.ts";

const rootRoute = createRootRoute({ component: AppFrame, notFoundComponent: NotFoundPage });
const getParentRoute = () => rootRoute;

const pages = [
  createRoute({ getParentRoute, path: "/", component: HomePage }),
  createRoute({
    getParentRoute,
    path: "/library",
    component: LibraryPage,
    validateSearch: (asked: LibrarySearch) => librarySearch({ ...asked }),
  }),
  createRoute({ getParentRoute, path: "/library/albums/$albumId", component: AlbumPage }),
  createRoute({ getParentRoute, path: "/library/artists/$artistId", component: ArtistPage }),
  createRoute({ getParentRoute, path: "/library/genres/$genre", component: GenrePage }),
  createRoute({
    getParentRoute,
    path: "/library/playlists/$playlistId",
    component: PlaylistPage,
    validateSearch: (asked: PlaylistSearch) => playlistSearch({ ...asked }),
  }),
  createRoute({ getParentRoute, path: "/library/books/$bookId", component: BookPage }),
  createRoute({ getParentRoute, path: "/library/authors/$authorId", component: AuthorPage }),
  createRoute({ getParentRoute, path: "/library/series/$seriesId", component: SeriesPage }),
  createRoute({
    getParentRoute,
    path: "/library/collections/$collectionId",
    component: CollectionPage,
  }),
  createRoute({
    getParentRoute,
    path: "/library/shows/$showId",
    component: ShowPage,
    validateSearch: (asked: ShowSearch) => showSearch({ ...asked }),
  }),
  createRoute({ getParentRoute, path: "/library/episodes/$episodeId", component: EpisodePage }),
  createRoute({ getParentRoute, path: "/player", component: PlayerPage }),
  createRoute({ getParentRoute, path: "/search", component: SearchPage }),
  createRoute({ getParentRoute, path: "/settings", component: SettingsPage }),
  createRoute({ getParentRoute, path: "/settings/diagnostics", component: DiagnosticsPage }),
  createRoute({ getParentRoute, path: "/settings/about", component: AboutPage }),
] as const;

// Written so that the finished app leaves them out. The journeys get the last two from a build of its own.
const coreDevelopment = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute,
        path: "/core-development",
        component: lazyRouteComponent(() =>
          import("./player/core-development-page.tsx").then(({ CoreDevelopmentPage }) => ({
            default: CoreDevelopmentPage,
          })),
        ),
      }),
    ]
  : [];
const playerDevelopment =
  import.meta.env.DEV || import.meta.env.MODE === "development-pages"
    ? [
        createRoute({
          getParentRoute,
          path: "/player-development",
          component: lazyRouteComponent(() =>
            import("./player/player-development-page.tsx").then(({ PlayerDevelopmentPage }) => ({
              default: PlayerDevelopmentPage,
            })),
          ),
        }),
      ]
    : [];
const madeUpNotices =
  import.meta.env.DEV || import.meta.env.MODE === "development-pages"
    ? [
        createRoute({
          getParentRoute,
          path: "/notices",
          component: lazyRouteComponent(() =>
            import("./shell/notices-page.tsx").then(({ NoticesPage }) => ({
              default: NoticesPage,
            })),
          ),
        }),
      ]
    : [];

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    ...pages,
    ...coreDevelopment,
    ...playerDevelopment,
    ...madeUpNotices,
  ]),
  scrollRestoration: true,
  defaultErrorComponent: CrashedPage,
  defaultOnCatch: (error) => void Effect.runPromise(diagnostics.record(logCrash(error))),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
