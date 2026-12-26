import { useLingui } from "@lingui/react/macro";
import { mediumHeading } from "@soundfold/text";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { useSource } from "../sources/use-source.ts";
import { Screen } from "./screen.tsx";

export function HomeScreen() {
  const { t } = useLingui();
  const music = useSource("music");
  const spoken = useSource("books-and-shows");
  return (
    <Screen
      heading={t`Welcome to Soundfold`}
      intro={t`One place to listen to everything on your own servers.`}
    >
      <View className="mt-section flex-row flex-wrap gap-x-8 gap-y-2">
        {music.state?.source && (
          <Text className="text-2xl text-foreground">{mediumHeading("music")}</Text>
        )}
        {spoken.state?.source && (
          <>
            <Text className="text-2xl text-foreground">{mediumHeading("audiobook")}</Text>
            <Text className="text-2xl text-foreground">{mediumHeading("podcast")}</Text>
          </>
        )}
      </View>
      <View className="mt-section gap-4">
        {/* The bottom bar has no room for it. */}
        <ButtonLink href="/settings" text={t`Settings`} look="secondary" />
        {process.env.EXPO_PUBLIC_PLAYBACK_PROOF === "1" && (
          <ButtonLink href="/playback-proof" text={t`Open playback proof`} look="secondary" />
        )}
      </View>
    </Screen>
  );
}
