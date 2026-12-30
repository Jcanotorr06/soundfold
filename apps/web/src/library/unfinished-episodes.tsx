import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";
import { Link } from "@tanstack/react-router";

import { WithMenu } from "#components/with-menu.tsx";

import { AddToUpNextItems } from "./add-to-up-next.tsx";
import { EpisodeCompletionItem } from "./completion-items.tsx";
import { tileClassName } from "./cover-grid.tsx";
import { GoToShowItem } from "./go-to-show-item.tsx";
import { HowFar } from "./how-far.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { UnfinishedRow } from "./unfinished-row.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";

const nothing: ReadonlyArray<EpisodeOfShow> = [];

export function UnfinishedEpisodesRow() {
  const { t } = useLingui();
  const unfinished = useShowsLibrary((library) => library.unfinished()) ?? nothing;
  return (
    <UnfinishedRow name={t`Unfinished Episodes`} items={unfinished} idOf={({ id }) => id}>
      {(episode) => (
        <WithMenu
          name={episode.title}
          className="relative"
          // Beside the text. The margin is as large as the item is wide, and so is the cover.
          buttonClassName="absolute -end-3 top-1 mt-[100%]"
          items={
            <>
              <AddToUpNextItems episode={episode} />
              <EpisodeCompletionItem episode={episode} />
              <GoToShowItem showId={episode.show.id} />
            </>
          }
        >
          <Link
            to="/library/episodes/$episodeId"
            params={{ episodeId: episode.id }}
            className={tileClassName}
          >
            <LibraryCover coverId={episode.show.coverId} library="shows" />
            <span className="mt-3 block pe-8 text-body">{episode.title}</span>
            <span className="block pe-8 text-caption text-muted-foreground">
              {episode.show.title}
            </span>
            {episode.heard && (
              <HowFar share={episode.heard.share} secondsLeft={episode.heard.secondsLeft} />
            )}
          </Link>
        </WithMenu>
      )}
    </UnfinishedRow>
  );
}
