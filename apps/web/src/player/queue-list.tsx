import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type ListeningState, type RowDrag, rowKeys, type Track } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import * as Result from "effect/Result";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";
import { RecentQueuesList, useRecentQueues } from "./recent-queues.tsx";
import { useCore, useListening } from "./use-player.ts";
import { useRowDrag } from "./use-row-drag.ts";

/** Two lines of text, in pixels. Each row is measured once it is drawn. */
const ROW = 64;

const HEADING = "queue-heading";

const nothing: ReadonlyArray<Track> = [];

/** The Queue, with shuffle and repeat, or the Recent Queues. It fills the height that it gets, and scrolls inside it. */
export function QueueList({
  close,
}: {
  /** The button that closes it, where it has one of its own. */
  readonly close?: ReactNode;
}) {
  const { t } = useLingui();
  const tracks = useListening(({ queue }) => queue) ?? nothing;
  const keys = rowKeys(tracks);
  const recentCount = useRecentQueues().length;
  const [isRecentShown, showRecent] = useState(false);
  // So that it doesn't open by itself once there are some again.
  if (isRecentShown && recentCount === 0) showRecent(false);
  const isEmpty = tracks.length === 0;
  function goToQueue() {
    showRecent(false);
    // The button that was pressed goes.
    document.getElementById(HEADING)?.focus();
  }
  return (
    <section aria-labelledby={HEADING} className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-1 ps-4 pe-2">
        <div className="min-w-0 grow py-2">
          <h2 id={HEADING} tabIndex={-1} className="text-title outline-none">
            {isRecentShown ? <Trans>Recent Queues</Trans> : <Trans>Queue</Trans>}
          </h2>
          <p className="text-caption text-muted-foreground">
            {isRecentShown ? (
              <Plural value={recentCount} one="# Queue" other="# Queues" />
            ) : (
              <Plural value={tracks.length} one="# Track" other="# Tracks" />
            )}
          </p>
        </div>
        {!isEmpty && !isRecentShown && <Modes />}
        {recentCount > 0 && (
          <Button
            variant="toggle"
            size="icon"
            aria-label={t`Recent Queues`}
            aria-pressed={isRecentShown}
            onClick={() => showRecent(!isRecentShown)}
          >
            <Icon name="clockCounterClockwise" />
          </Button>
        )}
        {close}
      </div>
      {isRecentShown ? (
        <RecentQueuesList onResume={goToQueue} />
      ) : isEmpty ? (
        <p className="px-4 py-2 text-body text-muted-foreground">
          <Trans>Nothing is in the Queue.</Trans>
        </p>
      ) : (
        <Rows tracks={tracks} keys={keys} />
      )}
    </section>
  );
}

const repeatIcons = { off: "repeat", queue: "repeat", track: "repeatOnce" } as const;

function Modes() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const shuffled = useListening((state) => state.shuffled);
  const repeat: ListeningState["repeat"] = useListening((state) => state.repeat) ?? "off";
  if (!core) return null;
  const { toggleShuffle, stepRepeat } = core.commands.player;
  const repeatNames = {
    off: t`Repeat`,
    queue: t`Repeat the Queue`,
    track: t`Repeat this Track`,
  };
  return (
    <>
      <Button
        variant="toggle"
        size="icon"
        aria-label={t`Shuffle`}
        aria-pressed={shuffled ?? false}
        onClick={() => void run(toggleShuffle)}
      >
        <Icon name="shuffle" />
      </Button>
      <Button
        variant="toggle"
        size="icon"
        aria-label={repeatNames[repeat]}
        aria-pressed={repeat !== "off"}
        onClick={() => void run(stepRepeat)}
      >
        <Icon name={repeatIcons[repeat]} />
      </Button>
    </>
  );
}

function Rows({
  tracks,
  keys,
}: {
  readonly tracks: ReadonlyArray<Track>;
  readonly keys: ReadonlyArray<string>;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const current = useListening(({ player }) => player.index) ?? 0;
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<RowDrag>();
  const [focused, setFocused] = useState<string>();
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useVirtualizer<HTMLDivElement, Element>({
    count: tracks.length,
    getScrollElement: () => box.current,
    estimateSize: () => ROW,
    getItemKey: (index) => keys[index] ?? index,
    overscan: 5,
    initialOffset: () => current * ROW,
    // The row that is dragged stays, and so does the one with focus, wherever it goes.
    rangeExtractor: (range) => {
      const kept = [drag?.from ?? -1, focused === undefined ? -1 : keys.indexOf(focused)];
      const shown = new Set([...defaultRangeExtractor(range), ...kept.filter((at) => at >= 0)]);
      return Array.from(shown).toSorted((one, other) => one - other);
    },
  });

  async function move(from: number, to: number | "next") {
    if (!core) return;
    const moved = await run(core.commands.player.move(from, to));
    if (Result.isFailure(moved) || moved.success === undefined) return;
    virtualizer.scrollToIndex(moved.success);
    announce(t`Moved to ${moved.success + 1} of ${tracks.length}`);
  }
  async function remove(index: number) {
    if (!core) return;
    removed.current = index;
    const done = await run(core.commands.player.remove(index));
    if (Result.isFailure(done)) return;
    announce(t`Removed from the Queue`);
    // No button is left to take the focus.
    if (tracks.length === 1) document.getElementById(HEADING)?.focus();
  }
  const handleProps = useRowDrag(virtualizer, drag, setDrag, (from, to) => void move(from, to));

  // Opens at the current Track, and stays with it unless the listener has scrolled away.
  const last = useRef<number>(undefined);
  useEffect(() => {
    const { startIndex = 0, endIndex = 0 } = virtualizer.range ?? {};
    const before = last.current;
    last.current = current;
    if (before === undefined) virtualizer.scrollToIndex(current, { align: "start" });
    else if (before >= startIndex && before <= endIndex) virtualizer.scrollToIndex(current);
  }, [current, virtualizer]);

  // The menu of a row that was removed can't give focus back to its button.
  const removed = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (removed.current === undefined) return;
    const next = Math.min(removed.current, tracks.length - 1);
    removed.current = undefined;
    box.current
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- A selector, which nobody reads.
      ?.querySelector<HTMLElement>(`[data-index="${next}"] [data-slot=dropdown-menu-trigger]`)
      ?.focus();
  }, [tracks]);

  if (!core) return null;
  const { playAt } = core.commands.player;
  const rows = virtualizer.getVirtualItems();
  // Where the dragged row would go. After the last row, no row starts there.
  const gap =
    rows.find(({ index }) => index === drag?.gap)?.start ??
    rows.find(({ index }) => index + 1 === drag?.gap)?.end;
  return (
    <div ref={box} className="min-h-0 grow overflow-y-auto overscroll-contain">
      <ol
        className="relative h-(--height)"
        style={{ "--height": `${virtualizer.getTotalSize()}px` }}
      >
        {rows.map(({ index, key, start }) => {
          const track = tracks[index];
          if (!track) return null;
          const { title, albumId } = track;
          return (
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- It only notes which row has focus.
            <li
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              aria-setsize={tracks.length}
              aria-posinset={index + 1}
              onFocus={() => setFocused(keys[index])}
              style={{ "--start": `${start}px` }}
              className={`absolute inset-x-0 top-(--start) ${drag?.from === index ? "opacity-50" : ""}`}
            >
              <WithMenu
                name={title}
                className="me-2 flex items-center"
                items={
                  <>
                    {index !== current && (
                      <DropdownMenuItem onClick={() => void move(index, "next")}>
                        {t`Play next`}
                      </DropdownMenuItem>
                    )}
                    {index > 0 && (
                      <DropdownMenuItem onClick={() => void move(index, index - 1)}>
                        {t`Move up`}
                      </DropdownMenuItem>
                    )}
                    {index < tracks.length - 1 && (
                      <DropdownMenuItem onClick={() => void move(index, index + 1)}>
                        {t`Move down`}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => void remove(index)}>
                      {t`Remove`}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      render={<Link to="/library/albums/$albumId" params={{ albumId }} />}
                    >
                      {t`Go to album`}
                    </DropdownMenuItem>
                  </>
                }
              >
                {/* Moving without dragging is in the menu. */}
                <span
                  aria-hidden
                  className="flex min-h-14 w-10 shrink-0 cursor-grab touch-none items-center select-none justify-center text-muted-foreground active:cursor-grabbing"
                  {...handleProps(index)}
                >
                  <Icon name="dotsSixVertical" className="size-5" />
                </span>
                <button
                  type="button"
                  aria-current={index === current}
                  className="flex min-h-14 min-w-0 grow items-center gap-3 rounded-sm py-2 text-start hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:font-bold"
                  onClick={() => void run(playAt(index))}
                >
                  <TrackText track={track} />
                </button>
              </WithMenu>
            </li>
          );
        })}
        {drag && (
          <li
            aria-hidden
            style={{ "--gap": `${gap ?? 0}px` }}
            className="pointer-events-none absolute inset-x-2 top-(--gap) border-t-2 border-primary"
          />
        )}
      </ol>
    </div>
  );
}

function TrackText({ track: { title, artist, durationSeconds } }: { readonly track: Track }) {
  return (
    <>
      <span className="min-w-0 grow">
        <span className="block text-body">{title}</span>
        <span className="block text-caption text-muted-foreground">{artist}</span>
      </span>
      <span className="shrink-0 text-caption whitespace-nowrap text-muted-foreground tabular-nums">
        <span aria-hidden>{clockText(durationSeconds)}</span>
        <span className="sr-only">{spokenClock(durationSeconds)}</span>
      </span>
    </>
  );
}
