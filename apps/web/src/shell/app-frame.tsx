import { Trans, useLingui } from "@lingui/react/macro";
import { Link, Outlet, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { type FocusEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { SourceKind } from "@soundfold/core";
import { useSource } from "../sources/use-source.ts";
import { ConnectPage } from "../sources/connect-page.tsx";
import { activeTab } from "../start-up.ts";
import { NoticeStrip } from "./notice-strip.tsx";
import { focusPage } from "./page.tsx";

const noticesEntry = /^\/notices\/?$/u.test(location.pathname);

const linkClassName =
  "flex min-h-12 items-center border-y-2 border-transparent px-1 text-body focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:border-b-primary aria-[current=page]:font-bold";

function Navigation({ withSettings }: { readonly withSettings: boolean }) {
  const { t } = useLingui();
  return (
    <nav aria-label={t`Main`} className="flex flex-wrap justify-center gap-x-4 px-2 md:gap-x-8">
      <Link to="/" activeOptions={{ exact: true }} className={linkClassName}>
        <Trans>Home</Trans>
      </Link>
      <Link to="/library" className={linkClassName}>
        <Trans>Library</Trans>
      </Link>
      <Link to="/search" className={linkClassName} aria-keyshortcuts="Control+K">
        <Trans>Search</Trans>
      </Link>
      {withSettings && (
        <Link to="/settings" className={linkClassName}>
          <Trans>Settings</Trans>
        </Link>
      )}
    </nav>
  );
}

const opensSearch = ({ key, ctrlKey, altKey, metaKey, shiftKey }: KeyboardEvent) =>
  key.toLowerCase() === "k" && ctrlKey && !altKey && !metaKey && !shiftKey;

/** Firefox leaves a control where it is if any part of it is clear, so this scrolls the rest of the way. */
function showWhole({ target }: FocusEvent<HTMLElement>) {
  // The page's heading takes focus without scrolling, so that going back keeps the listener's place.
  if (target.tabIndex >= 0 && target.matches(":focus-visible")) {
    target.scrollIntoView({ block: "nearest" });
  }
}

/** What every page sits in: the navigation, and the strip for notices. */
export function AppFrame() {
  const running = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  return running.status === "active" ? <SourceGate /> : null;
}

function SourceGate() {
  const music = useSource("music");
  const spoken = useSource("books-and-shows");
  const navigate = useNavigate();
  const [selection, select] = useState<SourceKind>();
  const kind =
    selection ??
    (music.state?.remembered || !spoken.state?.remembered ? "music" : "books-and-shows");
  const { connection, state } = kind === "music" ? music : spoken;
  const connected = Boolean(music.state?.source || spoken.state?.source);
  const path = useRouterState({ select: (router) => router.location.pathname });
  const proof =
    (import.meta.env.DEV && path === "/core-development") ||
    ((import.meta.env.DEV || import.meta.env.MODE === "development-pages") && noticesEntry);
  if (connected || proof) return <ConnectedFrame focusOnOpen={connected} />;
  if (!connection) return null;
  return (
    <ConnectPage
      key={kind}
      kind={kind}
      connection={connection}
      remembered={state?.remembered}
      chooseOther={() => select(kind === "music" ? "books-and-shows" : "music")}
      onConnected={() => {
        if (!state?.remembered) void navigate({ to: "/", replace: true });
      }}
    />
  );
}

function ConnectedFrame({ focusOnOpen }: { readonly focusOnOpen: boolean }) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  // styles.css keeps what has focus clear of both. They grow with the text size and with a notice.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      frame.current?.style.setProperty("--covered-top", `${top.current?.offsetHeight ?? 0}px`);
      frame.current?.style.setProperty(
        "--covered-bottom",
        `${bottom.current?.offsetHeight ?? 0}px`,
      );
    });
    if (top.current) observer.observe(top.current);
    if (bottom.current) observer.observe(bottom.current);
    return () => observer.disconnect();
  }, []);

  // The button that brought the app to this tab has gone, and focus with it.
  useEffect(() => {
    const tab = activeTab.state.getState();
    if (focusOnOpen || (tab.status === "active" && tab.tookOver)) focusPage();
  }, [focusOnOpen]);

  useEffect(
    () =>
      router.subscribe("onRendered", ({ fromLocation, pathChanged }) => {
        // When the app opens, focus stays where the browser puts it.
        if (fromLocation && pathChanged) focusPage();
      }),
    [router],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!opensSearch(event)) return;
      event.preventDefault();
      if (router.state.location.pathname === "/search") focusPage();
      else void router.navigate({ to: "/search" });
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [router]);

  return (
    <div ref={frame} className="flex min-h-dvh flex-col">
      <header ref={top} className="sticky top-0 z-10 border-b bg-background max-md:hidden">
        <Navigation withSettings />
      </header>
      <div className="grow" onFocus={showWhole}>
        <Outlet />
      </div>
      <div ref={bottom} className="pointer-events-none sticky bottom-0 z-10">
        <NoticeStrip />
        <div className="pointer-events-auto border-t bg-background md:hidden">
          <Navigation withSettings={false} />
        </div>
      </div>
    </div>
  );
}
