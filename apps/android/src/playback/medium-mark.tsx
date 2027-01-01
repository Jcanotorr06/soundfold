import { type Medium, mediumOfKind } from "@soundfold/core";
import { MARK_WIDTH, markPaths } from "@soundfold/design";
import { kindText } from "@soundfold/text";
import { useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { Name } from "../components/text.tsx";

/** At the standard text size, in dp. */
const WIDTH = 26;
const HEIGHT = 12;

/** What an item of a mixed list is, in words, after the small shape of its Medium. */
export function KindLine({
  kind,
  more,
  share = 0,
  belowCover = false,
}: {
  readonly kind: keyof typeof mediumOfKind;
  /** What comes after the kind, such as who made it. */
  readonly more: string;
  /** How much of it was heard, from 0 to 1. */
  readonly share?: number;
  /** A cover is too narrow for both in one line, so what comes after the kind goes below it. */
  readonly belowCover?: boolean;
}) {
  const line = (
    <Name className="text-caption text-muted-foreground">
      <Mark medium={mediumOfKind[kind]} share={share} />
      {`  ${kindText(kind, belowCover ? "" : more)}`}
    </Name>
  );
  if (!belowCover || more === "") return line;
  return (
    <>
      {line}
      <Name className="text-caption text-muted-foreground">{more}</Name>
    </>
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
    <View style={{ width, height }}>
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
