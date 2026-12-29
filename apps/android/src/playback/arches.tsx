import { archesPath } from "@soundfold/design";
import Svg, { Path } from "react-native-svg";

import { LINE_HEIGHT } from "./wave-tiles.ts";

/** The shape of a Book, across this many dp: one arch per Chapter. It keeps still. */
export function Arches({
  chapters,
  total,
  width,
  color,
  thickness,
}: {
  readonly chapters: ReadonlyArray<{ readonly startSeconds: number }>;
  /** How long the Book is, in seconds. */
  readonly total: number;
  readonly width: number;
  readonly color: string;
  readonly thickness: 2 | 4;
}) {
  const starts = chapters.map(({ startSeconds }) => startSeconds);
  return (
    <Svg width={width} height={LINE_HEIGHT} fill="none">
      <Path
        d={archesPath(starts, total, width)}
        stroke={color}
        strokeWidth={thickness}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
