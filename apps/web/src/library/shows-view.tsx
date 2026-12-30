import { Trans, useLingui } from "@lingui/react/macro";
import { episodeOrders, libraryOrders } from "@soundfold/core";

import { EpisodeList } from "./episode-list.tsx";
import { oneOf, showViews, useLibrarySearch } from "./library-search.ts";
import { OneList, ViewTabs } from "./library-views.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { ShowGrid } from "./show-grid.tsx";
import { UnfinishedEpisodesRow } from "./unfinished-episodes.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";
import { UpNextList } from "./up-next-list.tsx";

/** The library of Shows. */
export function Shows() {
  const { t } = useLingui();
  const [{ view }] = useLibrarySearch();
  return (
    <>
      <LoadingLine library="shows" />
      <UnfinishedEpisodesRow />
      <ViewTabs
        shown={oneOf(showViews, view) ?? "shows"}
        views={[
          { view: "shows", name: t`Shows`, Content: AllShows },
          { view: "new-episodes", name: t`New Episodes`, Content: NewEpisodes },
          { view: "up-next", name: t`Up Next`, Content: LibraryUpNext },
        ]}
      />
    </>
  );
}

function LibraryUpNext() {
  return (
    <div className="mt-4 h-[max(55dvh,20rem)]">
      <UpNextList inLibrary />
    </div>
  );
}

function AllShows() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(libraryOrders, sort) ?? "name";
  const shows = useShowsLibrary((library) => library.shows(order)) ?? [];
  return (
    <OneList
      library="shows"
      orders={libraryOrders}
      isEmpty={shows.length === 0}
      empty={<Trans>There are no Shows on your server yet.</Trans>}
    >
      <ShowGrid shows={shows} />
    </OneList>
  );
}

function NewEpisodes() {
  const [{ sort }] = useLibrarySearch();
  const order = oneOf(episodeOrders, sort) ?? "published";
  const episodes = useShowsLibrary((library) => library.newEpisodes(order)) ?? [];
  return (
    <OneList
      library="shows"
      orders={episodeOrders}
      isEmpty={episodes.length === 0}
      empty={<Trans>No new Episodes in the last 30 days.</Trans>}
    >
      <EpisodeList name={`new ${order}`} episodes={episodes} />
    </OneList>
  );
}
