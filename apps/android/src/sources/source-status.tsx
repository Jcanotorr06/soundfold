import type { SourceStatus } from "@soundfold/core";
import { sourceStatus } from "@soundfold/text";
import { View } from "react-native";

import { Text } from "../components/text.tsx";

const toneClassNames = {
  good: { dot: "bg-primary", words: "text-primary" },
  quiet: { dot: "bg-muted-foreground", words: "text-muted-foreground" },
  bad: { dot: "bg-destructive", words: "text-destructive" },
  none: { dot: "", words: "text-muted-foreground" },
};

/** What a server's row says. */
export function rowStatusText(state: SourceStatus): string {
  const { words, waiting } = sourceStatus(state);
  return waiting === undefined ? words : `${words} · ${waiting}`;
}

/** How a server is doing, in words. The dot only repeats it. */
export function SourceStatusLine({
  state,
  isSmall = false,
  text,
}: {
  readonly state: SourceStatus;
  readonly isSmall?: boolean;
  readonly text: string;
}) {
  const { dot, words } = toneClassNames[sourceStatus(state).tone];
  return (
    <View className="flex-row items-center gap-2">
      {dot !== "" && <View className={`size-2 shrink-0 rounded-full ${dot}`} />}
      <Text
        accessibilityLiveRegion={isSmall ? "none" : "polite"}
        className={`shrink ${isSmall ? "text-caption" : "text-body"} ${words}`}
      >
        {text}
      </Text>
    </View>
  );
}
