import { type ListeningLine, shareOf } from "@soundfold/core";
import { useIsFocused } from "expo-router";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";

import { useMotion } from "../device-settings.ts";
import { Arches } from "./arches.tsx";
import { Swells } from "./swells.tsx";
import { useWave, Wave } from "./wave.tsx";

/** The progress line in the shape of its Medium, across this many dp. What was heard is thicker, in the main color. */
export function PlayedShape({
  medium,
  chapters,
  durationSeconds,
  positionSeconds,
  width,
  playing = false,
}: Pick<ListeningLine, "medium" | "chapters" | "durationSeconds" | "positionSeconds"> & {
  readonly width: number;
  readonly playing?: boolean;
}) {
  const wave = useWave(playing && medium === "music", useMotion(), useIsFocused());
  const [primary = "", input = ""] = useCSSVariable(["--primary", "--input"]).map(String);
  const played = shareOf(positionSeconds, durationSeconds) * width;
  const shape = (color: string, thickness: 2 | 4) => {
    const line = { width, color, thickness };
    switch (medium) {
      case "music":
        return <Wave {...line} wave={wave} />;
      case "audiobook":
        return <Arches {...line} chapters={chapters} total={durationSeconds} />;
      case "podcast":
        return <Swells {...line} />;
    }
  };
  return (
    <View className="h-6">
      <View className="absolute inset-y-0 end-0 overflow-hidden" style={{ start: played }}>
        <View className="absolute inset-y-0" style={{ start: -played, width }}>
          {shape(input, 2)}
        </View>
      </View>
      <View className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: played }}>
        {shape(primary, 4)}
      </View>
    </View>
  );
}
