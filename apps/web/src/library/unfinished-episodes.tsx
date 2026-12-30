import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";

import { CoverRow } from "./cover-row.tsx";
import { EpisodeTile } from "./episode-tile.tsx";
import { HowFar } from "./how-far.tsx";
import { useShowsLibrary } from "./use-shows-library.ts";

const nothing: ReadonlyArray<EpisodeOfShow> = [];

export function UnfinishedEpisodesRow() {
  const { t } = useLingui();
  const unfinished = useShowsLibrary((library) => library.unfinished()) ?? nothing;
  return (
    <CoverRow name={t`Unfinished Episodes`} items={unfinished} idOf={({ id }) => id}>
      {(episode) => (
        <EpisodeTile episode={episode}>
          {episode.heard && (
            <HowFar share={episode.heard.share} secondsLeft={episode.heard.secondsLeft} />
          )}
        </EpisodeTile>
      )}
    </CoverRow>
  );
}
