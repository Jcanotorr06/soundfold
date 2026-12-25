import { Trans, useLingui } from "@lingui/react/macro";
import { mediumHeading } from "@soundfold/text";
import { Link } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";

export function HomeScreen() {
  const { t } = useLingui();
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="px-6 pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-5xl text-foreground">
        <Trans>Welcome to Soundfold</Trans>
      </Text>
      <Text className="mt-4 text-lg text-muted-foreground">
        <Trans>One place to listen to everything on your own servers.</Trans>
      </Text>
      <View className="mt-10 flex-row flex-wrap gap-x-8 gap-y-2">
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
