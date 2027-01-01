import { Pressable } from "react-native";

import { Text } from "./text.tsx";

export function SecondaryButton({
  text,
  expanded,
  onPress,
}: {
  readonly text: string;
  readonly expanded?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityState={expanded === undefined ? {} : { expanded }}
      className="min-h-12 justify-center self-start rounded-full bg-secondary px-6 py-2 active:opacity-80"
      onPress={onPress}
    >
      <Text className="text-lg text-foreground">{text}</Text>
    </Pressable>
  );
}
