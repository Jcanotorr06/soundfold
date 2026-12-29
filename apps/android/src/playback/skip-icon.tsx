import { iconPaths, iconViewBox } from "@soundfold/design";
import Svg, { Path, Text as SvgText } from "react-native-svg";
import { useCSSVariable } from "uniwind";

/** An arrow around the number of seconds that it skips. Its button says so in words. */
export function SkipIcon({
  name,
  seconds,
}: {
  readonly name: "arrowCounterClockwise" | "arrowClockwise";
  readonly seconds: number;
}) {
  const [fill, font] = useCSSVariable(["--foreground", "--font-sans"]).map(String);
  return (
    <Svg viewBox={iconViewBox} width={32} height={32} fill={fill ?? ""}>
      <Path d={iconPaths[name]} />
      <SvgText x={128} y={158} textAnchor="middle" fontSize={84} fontFamily={font ?? ""}>
        {seconds}
      </SvgText>
    </Svg>
  );
}
