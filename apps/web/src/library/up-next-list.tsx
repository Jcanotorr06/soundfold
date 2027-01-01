import { Trans, useLingui } from "@lingui/react/macro";
import { moveUpNext, type RowDrag, type UpNextEpisode } from "@soundfold/core";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import * as Result from "effect/Result";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { DropdownMenuItem } from "#components/ui/dropdown-menu.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { useCore, useUpNext } from "../player/use-player.ts";
import { useRowDrag } from "../player/use-row-drag.ts";
import { announce } from "../shell/announcer.tsx";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { EpisodeLink, PlayEpisode } from "./episode-list.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";

const EMPTY: ReadonlyArray<UpNextEpisode> = [];

/** The same ordered list in the Shows library and the player. */
export function UpNextList({
  close,
  inLibrary = false,
}: {
  readonly close?: ReactNode;
  readonly inLibrary?: boolean;
}) {
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- The virtualizer is mutable.
  "use no memo";

  const { t } = useLingui();
  const core = useCore();
  const run = useCommand();
  const saved = useUpNext();
  const [started, setStarted] = useState<ReadonlyArray<UpNextEpisode>>();
  const episodes = started ?? saved ?? EMPTY;
  const heading = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const removed = useRef<number>(undefined);
  const [drag, setDrag] = useState<RowDrag>();
  const [focused, setFocused] = useState<string>();
  // oxlint-disable-next-line react/incompatible-library -- The compiler is off for this component.
  const virtualizer = useVirtualizer<HTMLDivElement, Element>({
    count: episodes.length,
    getScrollElement: () => box.current,
    estimateSize: () => 84,
    getItemKey: (index) => episodes[index]?.id ?? index,
    overscan: 5,
    rangeExtractor: (range) => {
      const kept = [drag?.from ?? -1, episodes.findIndex(({ id }) => id === focused)];
      return Array.from(
        new Set([...defaultRangeExtractor(range), ...kept.filter((at) => at >= 0)]),
      ).toSorted((one, other) => one - other);
    },
  });

  async function move(from: number, to: number) {
    const edit = moveUpNext(episodes, from, to);
    if (!core || !edit) return;
    const done = await run(core.commands.upNext(edit));
    const order = core.upNext?.state.getState();
    const index = order?.findIndex(({ id }) => id === edit.episodeId) ?? -1;
    if (Result.isSuccess(done) && done.success && order && index >= 0) {
      virtualizer.scrollToIndex(index);
      announce(t`Moved to ${index + 1} of ${order.length}`);
    }
  }

  async function remove(episodeId: string, index: number) {
    if (!core) return;
    removed.current = index;
    const done = await run(core.commands.upNext({ kind: "remove", episodeId }));
    if (Result.isSuccess(done) && done.success) announce(t`Removed from Up Next`);
    else removed.current = undefined;
  }

  const handleProps = useRowDrag(
    virtualizer,
    drag,
    (next) => {
      setDrag(next);
      if (!next) setStarted(undefined);
    },
    (from, to) => void move(from, to),
  );
  useLayoutEffect(() => {
    if (removed.current === undefined) return;
    const next = Math.min(removed.current, episodes.length - 1);
    removed.current = undefined;
    const trigger = box.current?.querySelector<HTMLElement>(
      // oxlint-disable-next-line lingui/no-unlocalized-strings -- DOM selector.
      `[data-index="${next}"] [data-slot=dropdown-menu-trigger]`,
    );
    (trigger ?? heading.current)?.focus();
  }, [episodes]);

  const rows = virtualizer.getVirtualItems();
  const gap =
    rows.find(({ index }) => index === drag?.gap)?.start ??
    rows.find(({ index }) => index + 1 === drag?.gap)?.end;
  return (
    <div className="flex h-full flex-col">
      <div
        className={
          inLibrary ? "sr-only focus-within:not-sr-only" : "flex items-center justify-between py-2"
        }
      >
        <h2 ref={heading} tabIndex={-1} className="text-title">
          <Trans>Up Next</Trans>
        </h2>
        {close}
      </div>
      {saved && episodes.length === 0 && (
        <p className="py-3 text-body text-muted-foreground">
          <Trans>No Episodes in Up Next.</Trans>
        </p>
      )}
      <div ref={box} className="min-h-0 grow overflow-y-auto overscroll-contain">
        <ol
          className="relative h-(--height)"
          style={{ "--height": `${virtualizer.getTotalSize()}px` }}
        >
          {rows.map(({ index, key, start }) => {
            const episode = episodes[index];
            return (
              episode && (
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- It only notes which row has focus.
                <li
                  key={key}
                  ref={virtualizer.measureElement}
                  data-index={index}
                  aria-setsize={episodes.length}
                  aria-posinset={index + 1}
                  onFocus={() => setFocused(episode.id)}
                  style={{ "--start": `${start}px` }}
                  className={`absolute inset-x-0 top-(--start) border-b ${drag?.from === index ? "opacity-50" : ""}`}
                >
                  <UpNextRow
                    id={episode.id}
                    items={
                      <>
                        {index > 0 && (
                          <DropdownMenuItem
                            onClick={() => void move(index, index - 1)}
                          >{t`Move up`}</DropdownMenuItem>
                        )}
                        {index < episodes.length - 1 && (
                          <DropdownMenuItem
                            onClick={() => void move(index, index + 1)}
                          >{t`Move down`}</DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={() => void remove(episode.id, index)}
                        >{t`Remove`}</DropdownMenuItem>
                      </>
                    }
                  >
                    <span
                      aria-hidden
                      className="flex min-h-14 w-8 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground select-none active:cursor-grabbing"
                      onPointerDown={(event) => {
                        if (event.button === 0) setStarted(episodes);
                        handleProps(index).onPointerDown(event);
                      }}
                    >
                      <Icon name="dotsSixVertical" className="size-5" />
                    </span>
                  </UpNextRow>
                </li>
              )
            );
          })}
          {drag && gap !== undefined && (
            <li
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-(--gap) border-t-2 border-primary"
              style={{ "--gap": `${gap}px` }}
            />
          )}
        </ol>
      </div>
    </div>
  );
}

function UpNextRow({
  id,
  items,
  children,
}: {
  readonly id: string;
  readonly items: ReactNode;
  readonly children: ReactNode;
}) {
  const { t } = useLingui();
  const episode = useShowsLibrary((library) => library.episode(id));
  const now = useNow();
  const name = episode?.title ?? t`Episode unavailable`;
  return (
    <WithMenu name={name} items={items} className="me-2 flex items-center">
      {children}
      {episode ? (
        <>
          <EpisodeLink episode={episode} now={now} withShow />
          <PlayEpisode episode={episode} />
        </>
      ) : (
        <span className="grow py-3 text-body">{name}</span>
      )}
    </WithMenu>
  );
}
