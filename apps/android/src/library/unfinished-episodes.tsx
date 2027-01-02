import { useLingui } from "@lingui/react/macro";
import type { EpisodeOfShow } from "@soundfold/core";

import { Text } from "../components/text.tsx";
import { CoverRow } from "./cover-row.tsx";
import { EpisodeTile } from "./episode-tile.tsx";
import { HeardLine } from "./heard-line.tsx";
import { useEpisodeLength } from "./use-episode-length.ts";
import { useShownLibrary } from "./use-library.ts";

const nothing: ReadonlyArray<EpisodeOfShow> = [];

export function UnfinishedEpisodesRow() {
  const { t } = useLingui();
  const lengthOf = useEpisodeLength();
  const unfinished = useShownLibrary("shows", (library) => library.unfinished()) ?? nothing;
  return (
    <CoverRow name={t`Unfinished Episodes`} items={unfinished} idOf={({ id }) => id}>
      {(episode) => {
        const { shown, spoken } = lengthOf(episode);
        return (
          <EpisodeTile episode={episode} spoken={spoken}>
            <HeardLine share={episode.heard?.share ?? 0} className="mt-2" />
            <Text className="mt-1 text-caption text-muted-foreground">{shown}</Text>
          </EpisodeTile>
        );
      }}
    </CoverRow>
  );
}
