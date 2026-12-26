import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { Text } from "../components/text.tsx";

/** One screen above the bottom bar. */
export function Screen({
  heading,
  intro,
  above,
  behind,
  children,
}: {
  readonly heading: string;
  readonly intro?: string;
  /** What comes before the heading, such as a cover. */
  readonly above?: ReactNode;
  /** A background, such as a cover's light. */
  readonly behind?: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <View className="flex-1 bg-background">
      {behind}
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-gutter pt-safe-offset-16 pb-16"
      >
        {above}
        <Text accessibilityRole="header" className="text-display text-foreground">
          {heading}
        </Text>
        {intro !== undefined && (
          <Text className="mt-4 text-title text-muted-foreground">{intro}</Text>
        )}
        {children}
      </ScrollView>
    </View>
  );
}
