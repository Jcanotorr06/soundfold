import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

/** One page of the app. The browser's tab and history show its name. */
export function Page({
  name,
  heading,
  intro,
  children,
}: {
  readonly name: string;
  readonly heading?: string;
  readonly intro?: string;
  readonly children?: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <main className="mx-auto max-w-3xl px-gutter py-16 wrap-anywhere">
      <title>{t`${name} · Soundfold`}</title>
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
