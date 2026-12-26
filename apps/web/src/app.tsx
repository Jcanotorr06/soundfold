import { RouterProvider } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

import { router } from "./router.tsx";
import { OpenElsewherePage } from "./shell/open-elsewhere-page.tsx";
import { activeTab } from "./start-up.ts";

/** The app, in the one tab that may run it. */
export function App() {
  const status = useSyncExternalStore(
    activeTab.state.subscribe,
    () => activeTab.state.getState().status,
  );
  switch (status) {
    // Too short to show anything.
    case "starting":
      return null;
    case "elsewhere":
      return <OpenElsewherePage />;
    case "active":
      return <RouterProvider router={router} />;
  }
}
