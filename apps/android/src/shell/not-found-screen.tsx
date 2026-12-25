import { Trans } from "@lingui/react/macro";
import { Link } from "expo-router";
import { Pressable, ScrollView, Text } from "react-native";

export function NotFoundScreen() {
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="items-start px-6 pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-5xl text-foreground">
        <Trans>There is no page here</Trans>
      </Text>
      <Text className="mt-4 mb-10 text-lg text-muted-foreground">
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
