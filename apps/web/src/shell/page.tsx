import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

/** One page of the app. The browser's tab and history show its name. */
export function Page({
  name,
  heading,
  intro,
  above,
  wide,
  children,
}: {
  readonly name: string;
  readonly heading?: string;
  readonly intro?: string;
  /** What comes before the heading, such as a cover. */
  readonly above?: ReactNode;
  /** For covers side by side, which can fill more of the window than text can. */
  readonly wide?: boolean;
  readonly children?: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <main className={`mx-auto px-gutter py-16 wrap-anywhere ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
      <title>{t`${name} · Soundfold`}</title>
      {above}
      {/* Takes focus when the page opens, so that a screen reader says where the listener is. */}
      <h1 tabIndex={-1} className="text-display text-balance outline-none">
        {heading ?? name}
      </h1>
      {intro !== undefined && <p className="mt-4 text-title text-muted-foreground">{intro}</p>}
      {children}
    </main>
  );
}

/** Moves focus to the top of the page, without scrolling. */
export function focusPage() {
  document.querySelector("main")?.querySelector("h1")?.focus({ preventScroll: true });
}
