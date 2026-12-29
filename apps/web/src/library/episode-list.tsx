import { Trans } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { dateText, lengthText, spokenLength } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef } from "react";

import { WithMenu } from "#components/with-menu.tsx";

import { useNow } from "../use-now.ts";
import { GoToShowItem } from "./go-to-show-item.tsx";
import { HeardLine, TimeLeft } from "./how-far.tsx";
import { keepHeights, keptHeights } from "./kept-heights.ts";
import { LibraryCover } from "./library-cover.tsx";
import { usePlace } from "./use-place.ts";

/** Episodes below each other. Only the rows near the window are drawn, because a Show can have thousands. */
export function EpisodeList({
  episodes,
  isOfOneShow = false,
}: {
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
  const known = keptHeights(episodes, shape);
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
  useEffect(() => () => keepHeights(episodes, shape, virtualizer), [virtualizer, episodes, shape]);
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
            <li
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              aria-setsize={episodes.length}
              aria-posinset={index + 1}
              className="border-b"
            >
              {isOfOneShow ? (
                <EpisodeLink episode={episode} now={now} />
              ) : (
                <WithMenu
                  name={episode.title}
                  className="flex items-center"
                  items={<GoToShowItem showId={episode.showId} />}
                >
                  <EpisodeLink episode={episode} now={now} withShow />
                </WithMenu>
              )}
            </li>
          )
        );
      })}
    </ul>
  );
}

function EpisodeLink({
  episode,
  now,
  withShow = false,
}: {
  readonly episode: EpisodeOfShow;
  readonly now: number;
  readonly withShow?: boolean;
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
