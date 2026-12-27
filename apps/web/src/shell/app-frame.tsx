import { Trans, useLingui } from "@lingui/react/macro";
import { Link, Outlet, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import {
  type FocusEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { firstSourceKind, otherSourceKind, type SourceKind } from "@soundfold/core";
import type { CoverSource } from "@soundfold/design";
import { CoverLight } from "../cover-light/cover-light.tsx";
import { PageCover } from "../cover-light/page-cover.ts";
import { useCover } from "../library/use-music-library.ts";
import { BottomBar } from "../player/bottom-bar.tsx";
import { isPlaying, useCore, useCurrentTrack, useListening } from "../player/use-player.ts";
import { useSource } from "../sources/use-source.ts";
import { ConnectPage } from "../sources/connect-page.tsx";
import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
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

/** Whether a control uses Space itself. A slider doesn't, so Space can still pause from there. */
const usesSpace = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    // oxlint-disable-next-line lingui/no-unlocalized-strings -- A selector, which nobody reads.
    "button, input:not([type=range]), select, textarea, summary, [contenteditable], [role=button], [role=radio], [role=checkbox], [role=tab]",
  ) !== null;

const togglesPlaying = ({ key, ctrlKey, altKey, metaKey, shiftKey, target }: KeyboardEvent) =>
  key === " " && !ctrlKey && !altKey && !metaKey && !shiftKey && !usesSpace(target);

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
  const kind = selection ?? firstSourceKind(music.state?.remembered, spoken.state?.remembered);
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
      chooseOther={() => select(otherSourceKind(kind))}
      onConnected={() => {
        if (!state?.remembered) void navigate({ to: "/", replace: true });
      }}
    />
  );
}

/** Stays in view over the top or bottom of the page. styles.css keeps what has focus clear of it. */
function Covering({
  edge,
  children,
}: {
  readonly edge: "top" | "bottom";
  readonly children: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  // It grows with the text size, and with a notice or a player.
  useEffect(() => {
    const element = bar.current;
    const page = document.documentElement.style;
    if (!element) return undefined;
    const observer = new ResizeObserver(() =>
      page.setProperty(`--covered-${edge}`, `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      page.removeProperty(`--covered-${edge}`);
    };
  }, [edge]);
  return (
    <div
      ref={bar}
      className={`pointer-events-none sticky z-10 ${edge === "top" ? "top-0" : "bottom-0"}`}
    >
      {children}
    </div>
  );
}

/** Lights every page from what is played, or else from the cover that the page is about. */
function FrameLight({ pageCover }: { readonly pageCover: CoverSource | undefined }) {
  const track = useCurrentTrack();
  const address = useCover(track?.coverId);
  const playing = useListening(isPlaying) ?? false;
  const cover =
    track?.coverId !== undefined && address !== undefined
      ? { id: track.coverId, address }
      : undefined;
  return <CoverLight cover={track ? cover : pageCover} drifting={playing} />;
}

function ConnectedFrame({ focusOnOpen }: { readonly focusOnOpen: boolean }) {
  const router = useRouter();
  const run = useCommand();
  const core = useCore();
  // The player fills the window by itself.
  const isPlayer = useRouterState({ select: ({ location }) => location.pathname === "/player" });
  const [pageCover, setPageCover] = useState<CoverSource>();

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
      if (core && togglesPlaying(event)) {
        const state = core.state.getState();
        // Without a Queue, Space scrolls the page as usual.
        if (!state.queue) return;
        event.preventDefault();
        const { play, pause } = core.commands.player;
        if (!event.repeat) void run(isPlaying(state) ? pause : play);
        return;
      }
      if (!opensSearch(event)) return;
      event.preventDefault();
      if (router.state.location.pathname === "/search") focusPage();
      else void router.navigate({ to: "/search" });
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [router, core, run]);

  return (
    <div className="flex min-h-dvh flex-col">
      <FrameLight pageCover={pageCover} />
      {!isPlayer && (
        <Covering edge="top">
          <header className="pointer-events-auto border-b bg-background max-md:hidden">
            <Navigation withSettings />
          </header>
        </Covering>
      )}
      <div className="grow" onFocus={showWhole}>
        <PageCover value={setPageCover}>
          <Outlet />
        </PageCover>
      </div>
      {!isPlayer && (
        <Covering edge="bottom">
          <NoticeStrip />
          <div className="pointer-events-auto">
            <BottomBar />
            <div className="border-t bg-background md:hidden">
              <Navigation withSettings={false} />
            </div>
          </div>
        </Covering>
      )}
    </div>
  );
}
