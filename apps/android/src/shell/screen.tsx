import type { ReactNode } from "react";
import { ScrollView } from "react-native";

import { Text } from "../components/text.tsx";

/** One screen above the bottom bar. */
export function Screen({
  heading,
  intro,
  children,
}: {
  readonly heading: string;
  readonly intro?: string;
  readonly children?: ReactNode;
}) {
  return (
    <ScrollView
      className="flex-1 bg-background"
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="px-gutter pt-safe-offset-16 pb-16"
    >
      <Text accessibilityRole="header" className="text-display text-foreground">
        {heading}
      </Text>
      {intro !== undefined && (
        <Text className="mt-4 text-title text-muted-foreground">{intro}</Text>
      )}
      {children}
    </ScrollView>
  );
}
