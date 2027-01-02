import { useLingui } from "@lingui/react/macro";
import {
  type EpisodeOrder,
  episodeOrders,
  type LibraryOrder,
  libraryOrders,
} from "@soundfold/core";
import { type ReactNode, useRef, useState } from "react";

import { EpisodeList } from "./episode-list.tsx";
import { FilterRow } from "./downloaded-filter.tsx";
import { LibraryTop, SortRow, ViewHeader, type ViewProps } from "./library-views.tsx";
import { ShowGrid } from "./show-grid.tsx";
import { UnfinishedEpisodesRow } from "./unfinished-episodes.tsx";
import { useShownLibrary } from "./use-library.ts";
import { UpNextList } from "./up-next-list.tsx";

/** The library of Shows, below what `children` draws. */
export function Shows({ children }: { readonly children: ReactNode }) {
  const { t } = useLingui();
  const [view, setView] = useState<"shows" | "new-episodes" | "up-next">("shows");
  const [order, setOrder] = useState<LibraryOrder>("name");
  const [episodeOrder, setEpisodeOrder] = useState<EpisodeOrder>("published");
  const scrolledRef = useRef(0);
  const top = (
    <LibraryTop
      library="shows"
      heading={children}
      row={<UnfinishedEpisodesRow />}
      view={view}
      views={[
        { value: "shows", label: t`Shows` },
        { value: "new-episodes", label: t`New Episodes` },
        { value: "up-next", label: t`Up Next` },
      ]}
      scrolledRef={scrolledRef}
      onChange={(chosen) => {
        setView(chosen);
        // Each view starts in its usual order.
        setOrder("name");
        setEpisodeOrder("published");
      }}
    />
  );
  if (view === "up-next")
    return (
      <UpNextList
        header={
          <>
            {top}
            <FilterRow />
          </>
        }
      />
    );
  // Another order starts at its top.
  return view === "shows" ? (
    <AllShows
      key={order}
      order={order}
      header={
        <>
          {top}
          <SortRow orders={libraryOrders} order={order} onChange={setOrder} />
        </>
      }
    />
  ) : (
    <NewEpisodes
      key={episodeOrder}
      order={episodeOrder}
      header={
        <>
          {top}
          <SortRow orders={episodeOrders} order={episodeOrder} onChange={setEpisodeOrder} />
        </>
      }
    />
  );
}

function AllShows({ order, header }: ViewProps) {
  const { t } = useLingui();
  const shows = useShownLibrary("shows", (library) => library.shows(order)) ?? [];
  return (
    <ShowGrid
      shows={shows}
      header={
        <ViewHeader
          library="shows"
          above={header}
          isEmpty={shows.length === 0}
          empty={t`There are no Shows on your server yet.`}
        />
      }
    />
  );
}

function NewEpisodes({ order, header }: ViewProps<EpisodeOrder>) {
  const { t } = useLingui();
  const episodes = useShownLibrary("shows", (library) => library.newEpisodes(order)) ?? [];
  return (
    <EpisodeList
      episodes={episodes}
      header={
        <ViewHeader
          library="shows"
          above={header}
          isEmpty={episodes.length === 0}
          empty={t`No new Episodes in the last 30 days.`}
        />
      }
    />
  );
}
