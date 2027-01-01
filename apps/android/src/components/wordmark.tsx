import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { Text } from "./text.tsx";

/** Soundfold's name as a logo. The dot has the color of what has been played. docs/visual-design.md#wordmark */
export function Wordmark() {
  const { t } = useLingui();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t`Soundfold`}
      className="flex-row items-baseline self-start"
    >
      {/* oxlint-disable-next-line react/jsx-no-literals -- A logo, which no language translates. */}
      <Text className="font-heading text-2xl tracking-tighter text-foreground">soundfold</Text>
      <View className="ms-0.5 size-1.5 rounded-full bg-primary" />
    </View>
  );
}
