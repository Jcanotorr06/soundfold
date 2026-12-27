import { useLingui } from "@lingui/react/macro";
import { isPlaying, type Track } from "@soundfold/core";
import { basePalette, colorVariables, GLOW_REACH } from "@soundfold/design";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { ButtonLink } from "../components/button-link.tsx";
import { Text } from "../components/text.tsx";
import { CoverGlow, Lit } from "../cover-light/cover-light.tsx";
import { Cover } from "../cover-light/cover.tsx";
import { useCover } from "../library/use-music-library.ts";
import { useTheme } from "../settings/use-theme.ts";
import { NoticeStrip } from "../shell/notice-strip.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { useCurrentTrack, useListening } from "./use-player.ts";

const GUTTER = 24;

/** The full-screen player. */
export function PlayerScreen() {
  const { t } = useLingui();
  const router = useRouter();
  const track = useCurrentTrack();
  const playing = useListening(isPlaying) ?? false;
  return (
    <Lit drifting={playing} className="flex-1">
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow px-gutter pt-safe-offset-2 pb-safe-offset-6"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Close the player`}
          className="-ms-3 size-12 items-center justify-center rounded-full active:bg-secondary"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/");
          }}
        >
          {/* Two sides of a square, stood on its corner. */}
          <View className="-mt-1.5 size-3 rotate-45 border-e-2 border-b-2 border-foreground" />
        </Pressable>
        {track ? <Playing track={track} /> : <NothingYet />}
      </ScrollView>
    </Lit>
  );
}

function Playing({ track }: { readonly track: Track }) {
  const address = useCover(track.coverId);
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const size = Math.min(width - 2 * GUTTER, height * 0.42);
  return (
    <>
      {/* Text is only readable beside the glow. */}
      <View style={{ marginVertical: size * (GLOW_REACH + 0.01) }}>
        <View className="aspect-square items-center self-center" style={{ width: size }}>
          {address === undefined ? (
            <View className="size-full rounded-xs bg-secondary" />
          ) : (
            <View>
              <CoverGlow />
              <Cover source={address} name="" className="h-full" wideClassName="w-full" />
            </View>
          )}
        </View>
        <View className="absolute inset-x-0 -bottom-8">
          {/* A notice looks the same everywhere. */}
          <ScopedVariables variables={colorVariables(basePalette[theme])}>
            <NoticeStrip />
          </ScopedVariables>
        </View>
      </View>
      <Text accessibilityRole="header" className="text-display text-foreground">
        {track.title}
      </Text>
      <Text className="mt-2 text-title text-muted-foreground">{track.artist}</Text>
      <View className="mt-6">
        <ProgressLine withTimes />
      </View>
      <View className="mt-4">
        <PlayerControls large />
      </View>
    </>
  );
}

function NothingYet() {
  const { t } = useLingui();
  return (
    <View className="mt-section gap-6">
      <NoticeStrip />
      <Text accessibilityRole="header" className="text-title text-foreground">
        {t`Nothing has been played yet.`}
      </Text>
      <ButtonLink href="/library" text={t`Go to Library`} look="primary" />
    </View>
  );
}
