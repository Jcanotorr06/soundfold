import { Trans } from "@lingui/react/macro";
import type { RecentQueue } from "@soundfold/core";
import { type ReactNode, useRef } from "react";

import { LibraryCover } from "../library/library-cover.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useCurrentTrack, useListening } from "./use-player.ts";

const HEADING = "recent-queues-heading";

const nothing: ReadonlyArray<RecentQueue> = [];

export const useRecentQueues = () => useListening((state) => state.recentQueues) ?? nothing;

/** The Recent Queues side by side, at the top of the Music library. Without any, there is no row. */
export function RecentQueuesRow() {
  const queues = useRecentQueues();
  const hasCurrent = useCurrentTrack() !== undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  if (queues.length === 0) return null;
  // The button that is pressed goes. The row does too, when nothing takes its place there.
  function keepFocus() {
    if (queues.length > 1 || hasCurrent) heading.current?.focus({ preventScroll: true });
    else focusPage();
  }
  return (
    <section aria-labelledby={HEADING} className="my-4">
      <h2 ref={heading} id={HEADING} tabIndex={-1} className="text-heading outline-none">
        <Trans>Recent Queues</Trans>
      </h2>
      {/* The padding keeps focus outlines whole, which scrolling would cut off. */}
      <ul className="-mx-2 mt-2 flex gap-x-covers overflow-x-auto p-2">
        {queues.map((queue) => (
          <li key={queue.id} className="w-32 shrink-0">
            <ResumeButton
              queue={queue}
              className="block w-full rounded-xs text-start focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
              onResume={keepFocus}
            >
              <LibraryCover coverId={queue.track.coverId} />
              <span className="mt-3 block">
                <QueueText queue={queue} />
              </span>
            </ResumeButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Recent Queues below each other, in the Queue list. */
export function RecentQueuesList({ onResume }: { readonly onResume: () => void }) {
  return (
    <ul className="min-h-0 grow overflow-y-auto overscroll-contain px-2">
      {useRecentQueues().map((queue) => (
        <li key={queue.id}>
          <ResumeButton
            queue={queue}
            className="flex min-h-14 w-full items-center gap-3 rounded-sm p-2 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            onResume={onResume}
          >
            <span className="w-12 shrink-0">
              <LibraryCover coverId={queue.track.coverId} />
            </span>
            <span className="min-w-0 grow">
              <QueueText queue={queue} />
            </span>
          </ResumeButton>
        </li>
      ))}
    </ul>
  );
}

function ResumeButton({
  queue,
  className,
  onResume,
  children,
}: {
  readonly queue: RecentQueue;
  readonly className: string;
  readonly onResume: () => void;
  readonly children: ReactNode;
}) {
  const run = useCommand();
  const core = useCore();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        if (!core) return;
        onResume();
        void run(core.commands.player.resumeQueue(queue.id));
      }}
    >
      {children}
    </button>
  );
}

/** Where it goes on, because a Queue has no name. */
function QueueText({ queue: { track, trackCount, place } }: { readonly queue: RecentQueue }) {
  const position = place.index + 1;
  return (
    <>
      <span className="block text-body">{track.title}</span>
      {track.artist !== "" && (
        <span className="block text-caption text-muted-foreground">{track.artist}</span>
      )}
      <span className="block text-caption text-muted-foreground">
        <Trans>
          Track {position} of {trackCount}
        </Trans>
      </span>
    </>
  );
}
