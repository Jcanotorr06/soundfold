import { type IconName, iconPaths, iconViewBox } from "@soundfold/design";
import Svg, { Path } from "react-native-svg";
import { useCSSVariable } from "uniwind";

/** An icon, which a screen reader skips. What it sits in says what it is for. */
export function Icon({
  name,
  color = "--foreground",
}: {
  readonly name: IconName;
  readonly color?: "--foreground" | "--muted-foreground" | "--primary" | "--primary-foreground";
}) {
  const fill = String(useCSSVariable(color));
  return (
    <Svg viewBox={iconViewBox} width={24} height={24} fill={fill}>
      <Path d={iconPaths[name]} />
    </Svg>
  );
}
