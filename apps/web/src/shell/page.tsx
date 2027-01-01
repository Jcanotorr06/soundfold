import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

/**
 * The smaller heading of a page that Settings or the welcome opens. At large text in a narrow window, it
 * stops growing before "Audiobookshelf" would break.
 */
export const headingClassName =
  "text-heading text-balance outline-none [--text-heading:min(2rem,calc((100vw-2*var(--spacing-gutter))/7.8))]";

/** The heading of a page. The browser's tab and history show its name. */
export function PageHeading({
  name,
  heading,
  intro,
  isHeadingSeen = true,
}: {
  readonly name: string;
  readonly heading?: string | undefined;
  readonly intro?: string | undefined;
  readonly isHeadingSeen?: boolean | undefined;
}) {
  const { t } = useLingui();
  return (
    <>
      <title>{t`${name} · Soundfold`}</title>
      {/* Takes focus when the page opens, so that a screen reader says where the listener is. */}
      <h1
        tabIndex={-1}
        className={isHeadingSeen ? "text-display text-balance outline-none" : "sr-only"}
      >
        {heading ?? name}
      </h1>
      {intro !== undefined && <p className="mt-4 text-title text-muted-foreground">{intro}</p>}
    </>
  );
}

/** One page of the app. */
export function Page({
  name,
  heading,
  intro,
  isHeadingSeen,
  wide,
  action,
  children,
}: {
  readonly name: string;
  readonly heading?: string;
  readonly intro?: string;
  /** False where only a screen reader needs the heading. */
  readonly isHeadingSeen?: boolean;
  /** For covers side by side, which can fill more of the window than text can. */
  readonly wide?: boolean;
  /** A button beside the heading. */
  readonly action?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <main
      className={`relative mx-auto px-gutter py-16 wrap-anywhere ${wide ? "max-w-6xl" : "max-w-3xl"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div>
          <PageHeading name={name} heading={heading} intro={intro} isHeadingSeen={isHeadingSeen} />
        </div>
        {action}
      </div>
      {children}
    </main>
  );
}

/** Moves focus to the top of the page, without scrolling. */
export function focusPage() {
  document.querySelector("main")?.querySelector("h1")?.focus({ preventScroll: true });
}

/** For what can go while it, or something in it, has focus. The page takes it then, so that it isn't lost. */
export function useKeptFocus<Part extends HTMLElement>() {
  const element = useRef<Part>(null);
  useLayoutEffect(() => {
    const part = element.current;
    return () => {
      if (part?.contains(document.activeElement)) focusPage();
    };
  }, []);
  return element;
}

/**
 * The same for a list whose items can go, and take focus along. Give each item what this gives for its ID.
 */
export function useKeptListFocus(ids: ReadonlyArray<string>) {
  const focused = useRef<string>(undefined);
  useEffect(() => {
    if (focused.current === undefined || ids.includes(focused.current)) return;
    focused.current = undefined;
    if (document.activeElement === document.body) focusPage();
  }, [ids]);
  return (id: string) => ({
    onFocus: () => {
      focused.current = id;
    },
    onBlur: () => {
      focused.current = undefined;
    },
  });
}
