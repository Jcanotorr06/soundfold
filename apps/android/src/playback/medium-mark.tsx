import type { Medium } from "@soundfold/core";
import { MARK_WIDTH, markPaths } from "@soundfold/design";
import { useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { Text } from "../components/text.tsx";

/** At the standard text size, in dp. */
const WIDTH = 26;
const HEIGHT = 12;

/** What an item of a mixed list is, in words, after the small shape of its Medium. */
export function KindLine({
  medium,
  share = 0,
  text,
}: {
  readonly medium: Medium;
  /** How much of it was heard, from 0 to 1. */
  readonly share?: number;
  readonly text: string;
}) {
  return (
    <View className="flex-row gap-1.5 pe-9">
      <Mark medium={medium} share={share} />
      <Text className="shrink text-caption text-muted-foreground">{text}</Text>
    </View>
  );
}

/** What was heard is in the main color. */
function Mark({ medium, share }: { readonly medium: Medium; readonly share: number }) {
  const { fontScale } = useWindowDimensions();
  const [primary = "", input = ""] = useCSSVariable(["--primary", "--input"]).map(String);
  const [width, height] = [WIDTH * fontScale, HEIGHT * fontScale];
  const heard = share * width;
  const shape = (color: string, thickness: number) => (
    <Svg width={width} height={height} viewBox={`0 0 ${MARK_WIDTH} 24`} fill="none">
      <Path
        d={markPaths[medium]}
        stroke={color}
        strokeWidth={thickness}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
  return (
    // In the middle of the first line of the words.
    <View style={{ width, height, marginTop: 4 * fontScale }}>
      <View className="absolute inset-y-0 end-0 overflow-hidden" style={{ start: heard }}>
        <View className="absolute inset-y-0" style={{ start: -heard, width }}>
          {shape(input, 3)}
        </View>
      </View>
      <View className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: heard }}>
        {shape(primary, 5)}
      </View>
    </View>
  );
}
