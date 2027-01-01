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

import {
  currentSpoken,
  onlyRemembered,
  playerCover,
  sourceCanOpenApp,
  type SourceKind,
  willPause,
} from "@soundfold/core";
import { Icon } from "#components/icon.tsx";

import { CoverLight } from "../cover-light/cover-light.tsx";
import { UpNextList } from "../library/up-next-list.tsx";
import { useCoverSource } from "../library/use-library.ts";
import { BottomBar } from "../player/bottom-bar.tsx";
import { ChaptersPanel } from "../player/chapters-list.tsx";
import { useOffers } from "../player/offers.tsx";
import { NotesPanel } from "../player/notes-panel.tsx";
import { QueueButton, QueuePanel } from "../player/queue-panel.tsx";
import { SidePanel, SidePanelButton } from "../player/side-panel.tsx";
import { useCore, useCurrentBook, useCurrentEpisode, useListening } from "../player/use-player.ts";
import { focusSearchBox } from "../search/search-page.tsx";
import { useSource } from "../sources/use-source.ts";
import { ConnectPage, WelcomePage } from "../sources/connect-page.tsx";
import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { Announcer } from "./announcer.tsx";
import { LinesInViewContext } from "./listening-lines.tsx";
import { NoticeStrip } from "./notice-strip.tsx";
import { focusPage } from "./page.tsx";

const noticesEntry = /^\/notices\/?$/u.test(location.pathname);

const linkClassName =
  "flex min-h-12 items-center border-y-2 border-transparent px-1 text-body focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:border-b-primary aria-[current=page]:font-bold";

/** At the top of a wide window. */
function Navigation() {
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
      <Link to="/settings" className={linkClassName}>
        <Trans>Settings</Trans>
      </Link>
    </nav>
  );
}

/** At the bottom of a narrow window. Settings opens from Home. */
function BottomNavigation() {
  const { t } = useLingui();
  const links = [
    { to: "/", name: t`Home`, icon: "house", current: "houseFill" },
    { to: "/library", name: t`Library`, icon: "stack", current: "stackFill" },
    { to: "/search", name: t`Search`, icon: "magnifyingGlass", current: "magnifyingGlassFill" },
  ] as const;
  return (
    <nav aria-label={t`Main`} className="flex flex-wrap">
      {links.map(({ to, name, icon, current }) => (
        <Link
          key={to}
          to={to}
          activeOptions={{ exact: to === "/" }}
          aria-keyshortcuts={to === "/search" ? "Control+K" : undefined}
          className="flex min-h-14 min-w-max grow basis-0 flex-col items-center justify-center px-1 text-label text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:text-primary"
        >
          {({ isActive }) => (
            <>
              <Icon name={isActive ? current : icon} className="size-6" />
              {name}
            </>
          )}
        </Link>
      ))}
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
    "button, input:not([type=range]), select, textarea, summary, [contenteditable], [role=button], [role=radio], [role=checkbox], [role=tab], [role=menuitem], [role=grid] [aria-selected]",
  ) !== null;

const togglesPlaying = ({ key, ctrlKey, altKey, metaKey, shiftKey, target }: KeyboardEvent) =>
  key === " " && !ctrlKey && !altKey && !metaKey && !shiftKey && !usesSpace(target);

/** The page's heading takes focus without scrolling, so that going back keeps the listener's place. */
const staysClear = (focused: HTMLElement) =>
  focused.tabIndex >= 0 && focused.matches(":focus-visible");

/** Firefox leaves a control where it is if any part of it is clear, so this scrolls the rest of the way. */
function showWhole({ target }: FocusEvent<HTMLElement>) {
  if (staysClear(target)) target.scrollIntoView({ block: "nearest" });
}

/** The same for what already has focus, when a card or a notice appears over it. */
function showWholeAgain(coveredBefore: number, covered: number) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || !focused.closest("main") || !staysClear(focused)) return;
  const { bottom } = focused.getBoundingClientRect();
  // If it was out of sight already, the listener has scrolled away from it.
  const isCoveredNow = bottom <= innerHeight - coveredBefore && bottom > innerHeight - covered;
  if (isCoveredNow) focused.scrollIntoView({ block: "nearest" });
}

/** What every page sits in: the navigation, and the strip for notices. */
export function AppFrame() {
  const running = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  return running.status === "active" ? <SourceGate /> : null;
}

function SourceGate() {
  const { t } = useLingui();
  const music = useSource("music", sourceCanOpenApp);
  const spoken = useSource("books-and-shows", sourceCanOpenApp);
  const rememberedMusic = useSource("music", (status) => status?.remembered).state;
  const rememberedSpoken = useSource("books-and-shows", (status) => status?.remembered).state;
  const navigate = useNavigate();
  /** Which Source the listener chose, or null once they went back to choose again. */
  const [selection, select] = useState<SourceKind | null>();
  const connected = music.state || spoken.state;
  const path = useRouterState({ select: (router) => router.location.pathname });
  const proof =
    (import.meta.env.DEV && path === "/core-development") ||
    ((import.meta.env.DEV || import.meta.env.MODE === "development-pages") && noticesEntry);
  if (connected || proof) return <ConnectedFrame focusOnOpen={connected} />;
  if (!music.connection || !spoken.connection) return null;
  const kind =
    selection === undefined ? onlyRemembered(rememberedMusic, rememberedSpoken) : selection;
  if (!kind)
    return (
      <WelcomePage
        remembered={{ music: rememberedMusic, "books-and-shows": rememberedSpoken }}
        choose={select}
      />
    );
  const remembered = kind === "music" ? rememberedMusic : rememberedSpoken;
  return (
    <ConnectPage
      key={kind}
      kind={kind}
      connection={kind === "music" ? music.connection : spoken.connection}
      remembered={remembered}
      from={t`Sources`}
      back={() => select(null)}
      onConnected={() => {
        // For when no Source is left.
        select(undefined);
        if (!remembered) void navigate({ to: "/", replace: true });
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
    let before = 0;
    const observer = new ResizeObserver(() => {
      const height = element.offsetHeight;
      page.setProperty(`--covered-${edge}`, `${height}px`);
      if (edge === "bottom") showWholeAgain(before, height);
      before = height;
    });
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

/** Lights the player, open or collapsed, from the cover of what is played, or of the first thing it offers. */
function PlayerLight({ children }: { readonly children: ReactNode }) {
  const coverId = useListening((state) => playerCover(state)?.coverId);
  const library = useListening((state) => playerCover(state)?.library);
  const cover = useCoverSource(coverId, library);
  return <CoverLight cover={cover}>{children}</CoverLight>;
}

function ConnectedFrame({ focusOnOpen }: { readonly focusOnOpen: boolean }) {
  const { t } = useLingui();
  const router = useRouter();
  const run = useCommand();
  const core = useCore();
  // The player fills the window by itself.
  const isPlayer = useRouterState({ select: ({ location }) => location.pathname === "/player" });
  // Stays open from page to page.
  const [isListOpen, showList] = useState(false);
  const [episodePanel, setEpisodePanel] = useState<"notes" | "up-next">("notes");
  const [areLinesInView, showLinesInView] = useState(false);
  const book = useCurrentBook();
  const episode = useCurrentEpisode();
  const hasOffers = useOffers().length > 0;
  /** Set while Ctrl+K opens the page. A link to it leaves focus to the heading, as on any other page. */
  const opensForTyping = useRef(false);
  // It comes back with what is played next.
  const isListShown = isListOpen && !isPlayer && !hasOffers;
  const listButton = book ? (
    <SidePanelButton
      name={book.chapters.length > 0 ? t`Chapters` : t`Bookmarks`}
      icon={book.chapters.length > 0 ? "listNumbers" : "bookmarkSimple"}
      shown={isListShown}
      show={showList}
    />
  ) : episode ? (
    <>
      <SidePanelButton
        name={t`Notes`}
        icon="article"
        shown={isListShown && episodePanel === "notes"}
        show={(shown) => {
          setEpisodePanel("notes");
          showList(shown);
        }}
      />
      <SidePanelButton
        name={t`Up Next`}
        icon="queue"
        buttonId="up-next-panel-button"
        shown={isListShown && episodePanel === "up-next"}
        show={(shown) => {
          setEpisodePanel("up-next");
          showList(shown);
        }}
      />
    </>
  ) : (
    <QueueButton shown={isListShown} show={showList} />
  );

  // The button that brought the app to this tab has gone, and focus with it.
  useEffect(() => {
    const tab = activeTab.state.getState();
    if (focusOnOpen || (tab.status === "active" && tab.tookOver)) focusPage();
  }, [focusOnOpen]);

  useEffect(
    () =>
      router.subscribe("onRendered", ({ fromLocation, toLocation, pathChanged }) => {
        // When the app opens, focus stays where the browser puts it.
        if (!fromLocation || !pathChanged) return;
        if (opensForTyping.current && toLocation.pathname === "/search") focusSearchBox();
        else focusPage();
        opensForTyping.current = false;
      }),
    [router],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (core && togglesPlaying(event)) {
        const state = core.state.getState();
        // With nothing to play, or something else to choose, Space scrolls the page as usual.
        if ((!state.queue && !currentSpoken(state)) || state.offers.length > 0) return;
        event.preventDefault();
        const { play, pause } = core.commands.player;
        if (!event.repeat) void run(willPause(state) ? pause : play);
        return;
      }
      if (!opensSearch(event)) return;
      event.preventDefault();
      if (router.state.location.pathname === "/search") {
        focusSearchBox();
        return;
      }
      opensForTyping.current = true;
      void router.navigate({ to: "/search" });
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [router, core, run]);

  return (
    <PlayerLight>
      <div className="flex min-h-dvh flex-col">
        {!isPlayer && (
          <Covering edge="top">
            <header className="pointer-events-auto border-b bg-background max-md:hidden">
              <Navigation />
            </header>
          </Covering>
        )}
        <div className={`grow ${isListShown ? "md:pe-88" : ""}`} onFocus={showWhole}>
          <LinesInViewContext value={showLinesInView}>
            <Outlet />
          </LinesInViewContext>
        </div>
        {!isPlayer && (
          <Covering edge="bottom">
            <NoticeStrip />
            <BottomBar listButton={listButton} areLinesInView={areLinesInView} />
            <div className="pointer-events-auto border-t bg-background md:hidden">
              <BottomNavigation />
            </div>
          </Covering>
        )}
        {isListShown &&
          (book ? (
            <ChaptersPanel key={book.id} book={book} close={() => showList(false)} />
          ) : episode ? (
            episodePanel === "notes" ? (
              <NotesPanel key={episode.id} episode={episode} close={() => showList(false)} />
            ) : (
              <SidePanel
                name={t`Up Next`}
                closeName={t`Close Up Next`}
                buttonId="up-next-panel-button"
                close={() => showList(false)}
                className="px-3"
              >
                {(close) => <UpNextList close={close} />}
              </SidePanel>
            )
          ) : (
            <QueuePanel close={() => showList(false)} />
          ))}
        <Announcer />
      </div>
    </PlayerLight>
  );
}
