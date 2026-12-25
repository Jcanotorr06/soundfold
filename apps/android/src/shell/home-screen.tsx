import { Trans, useLingui } from "@lingui/react/macro";
import { mediumHeading } from "@soundfold/text";
import { Link } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { Text } from "../components/text.tsx";

export function HomeScreen() {
  const { t } = useLingui();
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="px-gutter pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-display text-foreground">
        <Trans>Welcome to Soundfold</Trans>
      </Text>
      <Text className="mt-4 text-title text-muted-foreground">
        <Trans>One place to listen to everything on your own servers.</Trans>
      </Text>
      <View className="mt-section flex-row flex-wrap gap-x-8 gap-y-2">
        <Text className="text-2xl text-foreground">{mediumHeading("music")}</Text>
        <Text className="text-2xl text-foreground">{mediumHeading("audiobook")}</Text>
        <Text className="text-2xl text-foreground">{mediumHeading("podcast")}</Text>
      </View>
      {process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1" && (
        <Link href="/playback-proof" asChild>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t`Open playback proof`}
            className="mt-6 min-h-12 justify-center"
          >
            <Text className="text-lg text-foreground">
              <Trans>Open playback proof</Trans>
            </Text>
          </Pressable>
        </Link>
      )}
    </ScrollView>
  );
}
