import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";

import { Text } from "../components/text.tsx";

/** The name of a screen, and a line about it. */
export function ScreenHeading({
  heading,
  intro,
}: {
  readonly heading: string;
  readonly intro?: string | undefined;
}) {
  return (
    <>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {heading}
      </Text>
      {intro !== undefined && (
        <Text className="mt-4 text-title text-muted-foreground">{intro}</Text>
      )}
    </>
  );
}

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
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-gutter pt-safe-offset-16 pb-16"
      >
        <ScreenHeading heading={heading} intro={intro} />
        {children}
      </ScrollView>
    </View>
  );
}
