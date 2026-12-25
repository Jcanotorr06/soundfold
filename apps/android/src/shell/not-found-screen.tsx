import { Trans } from "@lingui/react/macro";
import { Link } from "expo-router";
import { Pressable, ScrollView } from "react-native";

import { Text } from "../components/text.tsx";

export function NotFoundScreen() {
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="items-start px-gutter pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-display text-foreground">
        <Trans>There is no page here</Trans>
      </Text>
      <Text className="mt-4 mb-section text-title text-muted-foreground">
        <Trans>The address may be mistyped, or the page may have moved.</Trans>
      </Text>
      <Link href="/" replace asChild>
        <Pressable
          accessibilityRole="link"
          className="min-h-12 justify-center rounded-full bg-primary px-6 active:opacity-80"
        >
          <Text className="text-lg text-primary-foreground">
            <Trans>Go to Home</Trans>
          </Text>
        </Pressable>
      </Link>
    </ScrollView>
  );
}
