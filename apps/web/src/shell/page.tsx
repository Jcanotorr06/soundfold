import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useLayoutEffect, useRef } from "react";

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
  children,
}: {
  readonly name: string;
  readonly heading?: string;
  readonly intro?: string;
  /** False where only a screen reader needs the heading. */
  readonly isHeadingSeen?: boolean;
  /** For covers side by side, which can fill more of the window than text can. */
  readonly wide?: boolean;
  readonly children?: ReactNode;
}) {
  return (
    <main className={`mx-auto px-gutter py-16 wrap-anywhere ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      <PageHeading name={name} heading={heading} intro={intro} isHeadingSeen={isHeadingSeen} />
      {children}
    </main>
  );
}

/** Moves focus to the top of the page, without scrolling. */
export function focusPage() {
  document.querySelector("main")?.querySelector("h1")?.focus({ preventScroll: true });
}

/** For a button that can go while it has focus. The page takes it then, so that it isn't lost. */
export function useKeptFocus<Part extends HTMLElement>() {
  const element = useRef<Part>(null);
  useLayoutEffect(() => {
    const button = element.current;
    return () => {
      if (button && button === document.activeElement) focusPage();
    };
  }, []);
  return element;
}
