import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";

import { HomePage } from "./shell/home-page.tsx";
import { NotFoundPage } from "./shell/not-found-page.tsx";

const rootRoute = createRootRoute({ notFoundComponent: NotFoundPage });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

export const router = createRouter({ routeTree: rootRoute.addChildren([homeRoute]) });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
