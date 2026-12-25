import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";

import { HomePage } from "./shell/home-page.tsx";
import { NotFoundPage } from "./shell/not-found-page.tsx";

const rootRoute = createRootRoute({ notFoundComponent: NotFoundPage });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const developmentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/core-development",
  component: lazyRouteComponent(() =>
    import("./player/core-development-page.tsx").then(({ CoreDevelopmentPage }) => ({
      default: CoreDevelopmentPage,
    })),
  ),
});

export const router = createRouter({
  routeTree: rootRoute.addChildren(
    import.meta.env.DEV ? [homeRoute, developmentRoute] : [homeRoute],
  ),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
