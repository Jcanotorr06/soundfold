import { swellsPath } from "@soundfold/design";
import Svg, { Path } from "react-native-svg";

import { LINE_HEIGHT } from "./wave-tiles.ts";

/** The shape of an Episode, across this many dp. It keeps still. */
export function Swells({
  width,
  color,
  thickness,
}: {
  readonly width: number;
  readonly color: string;
  readonly thickness: 2 | 4;
}) {
  return (
    <Svg width={width} height={LINE_HEIGHT} fill="none">
      <Path d={swellsPath(width)} stroke={color} strokeWidth={thickness} strokeLinejoin="round" />
    </Svg>
  );
}
