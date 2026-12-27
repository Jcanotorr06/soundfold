import { View } from "react-native";
import { useCSSVariable } from "uniwind";

// Drawn from triangles and bars, because Android can't draw paths without more native code.

/** The edge of a box without a size. Android draws the other edges black unless each is named. */
function Triangle({
  towards,
  color,
}: {
  readonly towards: "start" | "end";
  readonly color: "--foreground" | "--primary-foreground";
}) {
  const shown = String(useCSSVariable(color));
  const [startWidth, endWidth] = towards === "end" ? [13, 0] : [0, 13];
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderTopWidth: 8,
        borderBottomWidth: 8,
        borderStartWidth: startWidth,
        borderEndWidth: endWidth,
        borderTopColor: "transparent",
        borderBottomColor: "transparent",
        borderStartColor: shown,
        borderEndColor: shown,
      }}
    />
  );
}

export const PlayIcon = () => (
  <View className="ms-1">
    <Triangle towards="end" color="--primary-foreground" />
  </View>
);
export const PauseIcon = () => (
  <View className="flex-row gap-1">
    <View className="h-4 w-1 bg-primary-foreground" />
    <View className="h-4 w-1 bg-primary-foreground" />
  </View>
);
export const NextIcon = () => (
  <View className="flex-row gap-0.5">
    <Triangle towards="end" color="--foreground" />
    <View className="h-4 w-0.5 rounded-full bg-foreground" />
  </View>
);
export const PreviousIcon = () => (
  <View className="flex-row gap-0.5">
    <View className="h-4 w-0.5 rounded-full bg-foreground" />
    <Triangle towards="start" color="--foreground" />
  </View>
);
