import { useLingui } from "@lingui/react/macro";
import type { IconName } from "@soundfold/design";
import { Pressable } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";

/** The main button on the page of something that plays. */
export function PlayButton({
  name,
  onPlay,
}: {
  readonly name: string;
  readonly onPlay: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      className="min-h-12 flex-row items-center gap-3 rounded-full bg-primary px-5 py-2 active:opacity-80"
      onPress={onPlay}
    >
      <Icon name="playFill" color="--primary-foreground" />
      <Text className="text-lg text-primary-foreground">{name}</Text>
    </Pressable>
  );
}

/** Another button beside the main one. */
export function QuietButton({
  name,
  icon,
  onPress,
}: {
  readonly name: string;
  readonly icon: IconName;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      className="min-h-12 flex-row items-center gap-3 rounded-full bg-secondary px-5 py-2 active:opacity-80"
      onPress={onPress}
    >
      <Icon name={icon} />
      <Text className="text-lg text-foreground">{name}</Text>
    </Pressable>
  );
}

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
      <PlayButton name={t`Play`} onPlay={onPlay} />
      <QuietButton name={t`Shuffle`} icon="shuffle" onPress={onShuffle} />
    </>
  );
}
