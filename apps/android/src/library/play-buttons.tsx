import { useLingui } from "@lingui/react/macro";
import { Pressable } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";

/** The main buttons on the page of something with Tracks in it. */
export function PlayButtons({
  onPlay,
  onShuffle,
}: {
  readonly onPlay: () => void;
  readonly onShuffle: () => void;
}) {
  const { t } = useLingui();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Play`}
        className="min-h-12 flex-row items-center gap-3 rounded-full bg-primary px-5 py-2 active:opacity-80"
        onPress={onPlay}
      >
        <Icon name="playFill" color="--primary-foreground" />
        <Text className="text-lg text-primary-foreground">{t`Play`}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Shuffle`}
        className="min-h-12 flex-row items-center gap-3 rounded-full bg-secondary px-5 py-2 active:opacity-80"
        onPress={onShuffle}
      >
        <Icon name="shuffle" />
        <Text className="text-lg text-foreground">{t`Shuffle`}</Text>
      </Pressable>
    </>
  );
}
