import type { Track } from "@soundfold/core";
import type { ReactElement } from "react";

import { RowList } from "./row-list.tsx";
import { TrackRow } from "./track-row.tsx";

/** Tracks from many albums, below a header that scrolls with them. */
export const TrackList = ({
  tracks,
  keys,
  header,
  onPlay,
}: {
  readonly tracks: ReadonlyArray<Track>;
  /** One for each row, where the same Track can be in several. */
  readonly keys?: ReadonlyArray<string>;
  /** As wide as the screen. */
  readonly header: ReactElement;
  readonly onPlay: (index: number) => void;
}) => (
  <RowList items={tracks} {...(keys ? { keys } : {})} header={header}>
    {(track, index) => <TrackRow track={track} showNumber={false} onPlay={() => onPlay(index)} />}
  </RowList>
);
