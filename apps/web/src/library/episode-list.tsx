import { Trans, useLingui } from "@lingui/react/macro";
import { type EpisodeOfShow, isEpisodeBegun } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { WithMenu } from "#components/with-menu.tsx";

import { useCore } from "../player/use-player.ts";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { AddToUpNextButton, AddToUpNextItems } from "./add-to-up-next.tsx";
import { EpisodeCompletionItem } from "./completion-items.tsx";
import { GoToShowItem } from "./go-to-show-item.tsx";
import { HeardLine, TimeLeft } from "./how-far.tsx";
import { keepHeights, keptHeights } from "./kept-heights.ts";
import { LibraryCover } from "./library-cover.tsx";
import { usePlace } from "./use-place.ts";

/** Episodes below each other. Only the rows near the window are drawn, because a Show can have thousands. */
export function EpisodeList({
  name,
  episodes,
  isOfOneShow = false,
}: {
  /** Tells the list from others, so that going back finds the same place in it. */
  readonly name: string;
  readonly episodes: ReadonlyArray<EpisodeOfShow>;
  /** Where the page already says which Show they are of. */
  readonly isOfOneShow?: boolean;
}) {
  // React Compiler would keep the first rows, because the virtualizer is the same object every time.
  // oxlint-disable-next-line lingui/no-unlocalized-strings -- It is a directive, not text.
  "use no memo";

  const now = useNow();
  const list = useRef<HTMLUListElement>(null);
  const { top, width } = usePlace(list);
  const shape = `${width}`;
  // By a name, because the list changes every few seconds while one of its Episodes plays.
  const known = keptHeights(name, shape);
  // oxlint-disable-next-line react/incompatible-library -- The directive above deals with this.
  const virtualizer = useWindowVirtualizer({
    count: width === 0 ? 0 : episodes.length,
    // A title and the line below it. Each row is measured once it is drawn.
    estimateSize: (index) => known?.get(index) ?? 73,
    overscan: 5,
    scrollMargin: top,
    initialOffset: () => scrollY,
    getItemKey: (index) => episodes[index]?.id ?? index,
  });
  useEffect(() => () => keepHeights(name, shape, virtualizer), [virtualizer, name, shape]);
  // The Episode whose row has focus. A row that leaves the list takes its focus along.
  const focused = useRef<string>(undefined);
  useEffect(() => {
    if (focused.current === undefined || episodes.some(({ id }) => id === focused.current)) return;
    focused.current = undefined;
    if (document.activeElement === document.body) focusPage();
  }, [episodes]);
  const rows = virtualizer.getVirtualItems();
  const [first, last] = [rows[0], rows.at(-1)];
  return (
    <ul
      ref={list}
      className="mt-4 pt-(--above) pb-(--below)"
      style={{
        "--above": `${first ? first.start - top : 0}px`,
        "--below": `${last ? virtualizer.getTotalSize() + top - last.end : 0}px`,
      }}
    >
      {rows.map(({ index, key }) => {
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
              className="border-b"
              onFocus={() => (focused.current = episode.id)}
              onBlur={() => (focused.current = undefined)}
            >
              <WithMenu
                name={episode.title}
                className="flex items-center"
                items={
                  <>
                    <AddToUpNextItems episode={episode} />
                    <EpisodeCompletionItem episode={episode} />
                    {!isOfOneShow && <GoToShowItem showId={episode.showId} />}
                  </>
                }
              >
                <EpisodeLink episode={episode} now={now} withShow={!isOfOneShow} />
                <PlayEpisode episode={episode} />
                <AddToUpNextButton episode={episode} />
              </WithMenu>
            </li>
          )
        );
      })}
    </ul>
  );
}

export function EpisodeLink({
  episode,
  now,
  withShow,
}: {
  readonly episode: EpisodeOfShow;
  readonly now: number;
  readonly withShow: boolean;
}) {
  const { id, title, show } = episode;
  return (
    <Link
      to="/library/episodes/$episodeId"
      params={{ episodeId: id }}
      className="-mx-2 flex min-h-14 min-w-0 flex-1 items-center gap-4 rounded-sm px-2 py-3 hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring"
    >
      {withShow && (
        <span className="w-12 shrink-0">
          <LibraryCover coverId={show.coverId} library="shows" />
        </span>
      )}
      <span className="min-w-0 grow">
        <span className="block text-body">{title}</span>
        {withShow && <span className="block text-caption text-muted-foreground">{show.title}</span>}
        <span className="block text-caption text-muted-foreground">
          <EpisodeDetails episode={episode} now={now} />
        </span>
      </span>
    </Link>
  );
}

export function PlayEpisode({ episode }: { readonly episode: EpisodeOfShow }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const { id, title } = episode;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={isEpisodeBegun(episode) ? t`Resume ${title}` : t`Play ${title}`}
      onClick={() => {
        if (core) void run(core.commands.player.playEpisode(id));
      }}
    >
      <Icon name="playFill" />
    </Button>
  );
}

/** When it was published, and how long it is or how much of it is left. */
export function EpisodeDetails({
  episode: { publishedAt, durationSeconds, heard },
  now,
}: {
  readonly episode: EpisodeOfShow;
  readonly now: number;
}) {
  return (
    <>
      {publishedAt !== undefined && `${dateText(publishedAt, now)} · `}
      {!heard ? (
        <>
          <span aria-hidden>{lengthText(durationSeconds)}</span>
          <span className="sr-only">{spokenLength(durationSeconds)}</span>
        </>
      ) : heard.finished ? (
        <Trans>Finished</Trans>
      ) : (
        <>
          <TimeLeft seconds={heard.secondsLeft} />
          <HeardLine share={heard.share} className="mt-2 max-w-48" />
        </>
      )}
    </>
  );
}
