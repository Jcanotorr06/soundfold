import { useLingui } from "@lingui/react/macro";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { Lit } from "../cover-light/cover-light.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { useCurrentTrack } from "./use-player.ts";

/** What is played, above the navigation. It is there once there is a Queue. */
export function PlayerBar() {
  const { t } = useLingui();
  const router = useRouter();
  const track = useCurrentTrack();
  if (!track) return null;
  const open = () => router.push("/player");
  return (
    <Lit className="border-t border-border px-gutter pt-2">
      <View className="flex-row flex-wrap items-center gap-x-2">
        <View className="min-w-40 flex-1 flex-row items-center gap-3">
          <Pressable
            accessibilityRole="button"
            // Always the same, so that a screen reader doesn't announce the next Track.
            accessibilityLabel={t`Open the player`}
            className="size-12 active:opacity-80"
            onPress={open}
          >
            <LibraryCover coverId={track.coverId} />
          </Pressable>
          <Pressable
            accessibilityLabel={[track.title, track.artist].filter(Boolean).join(", ")}
            className="min-h-12 shrink grow justify-center active:opacity-80"
            onPress={open}
          >
            <Text className="text-caption font-bold text-foreground">{track.title}</Text>
            <Text className="text-caption text-muted-foreground">{track.artist}</Text>
          </Pressable>
        </View>
        <PlayerControls />
      </View>
      <ProgressLine />
    </Lit>
  );
}
