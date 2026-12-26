import { useLingui } from "@lingui/react/macro";
import type { ShownNotice } from "@soundfold/core";
import { noticeWords } from "@soundfold/text";
import { type FocusEvent, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { Button } from "#components/ui/button.tsx";

import { notices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { focusPage } from "./page.tsx";

const useNotice = () =>
  useSyncExternalStore(notices.state.subscribe, () => notices.state.getState().notice);

/** One notice at a time, just above the bottom bar. The core decides which. */
export function NoticeStrip() {
  const notice = useNotice();
  return (
    // Always there, because a screen reader announces only what changes inside it.
    <div aria-live="polite" aria-atomic>
      {notice && <NoticeCard key={notice.id} notice={notice} />}
    </div>
  );
}

function NoticeCard({ notice }: { readonly notice: ShownNotice }) {
  const { t } = useLingui();
  const run = useCommand();
  const { message, action } = noticeWords(notice);
  const card = useRef<HTMLDivElement>(null);
  const cameFrom = useRef<EventTarget>(null);
  const hold = (why: "focus" | "pointer", on: boolean) => void run(notices.hold(why, on));

  // F6 reaches the notice before its time is up, however much of the page is in between.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "F6" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      event.preventDefault();
      card.current?.querySelector("button")?.focus();
    }
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, []);

  // A notice that goes while it has focus gives it back. No event says that focus or the pointer left.
  useLayoutEffect(() => {
    const element = card.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        const back = cameFrom.current;
        if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
        else focusPage();
      }
      void run(notices.hold("focus", false));
      void run(notices.hold("pointer", false));
    };
  }, [run]);

  function onFocus({ currentTarget, relatedTarget }: FocusEvent) {
    hold("focus", true);
    // It is empty when the listener comes back from another window.
    if (relatedTarget && !currentTarget.contains(relatedTarget)) cameFrom.current = relatedTarget;
  }

  return (
    <div
      ref={card}
      className="pointer-events-auto mx-auto mb-3 flex w-[calc(100%-2*var(--spacing-gutter))] max-w-xl flex-wrap items-center gap-x-2 rounded-3xl border bg-card py-1 ps-5 pe-1 text-card-foreground shadow-lg"
      onPointerEnter={() => hold("pointer", true)}
      onPointerLeave={() => hold("pointer", false)}
      onFocus={onFocus}
      // Focus stays where it is while the listener is in another window.
      onBlur={({ currentTarget }) => hold("focus", currentTarget.contains(document.activeElement))}
    >
      {/* A long message at a large text size scrolls, so that the strip never fills the window. */}
      <p className="max-h-[30dvh] min-w-0 grow overflow-y-auto basis-40 py-2 text-body wrap-anywhere">
        {message}
      </p>
      <div className="ms-auto flex items-center">
        {action !== undefined && (
          <Button variant="link" onClick={() => void run(notices.act(notice.id))}>
            {action}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={t`Dismiss`}
          onClick={() => void run(notices.dismiss(notice.id))}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </Button>
      </div>
    </div>
  );
}
