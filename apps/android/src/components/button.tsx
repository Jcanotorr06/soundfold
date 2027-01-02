import { Pressable } from "react-native";

import { looks } from "./button-link.tsx";
import { Text } from "./text.tsx";

export function Button({
  text,
  spoken = text,
  look,
  expanded,
  onPress,
}: {
  readonly text: string;
  /** What a screen reader says where several buttons have the same text. */
  readonly spoken?: string;
  readonly look: keyof typeof looks;
  readonly expanded?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={expanded === undefined ? {} : { expanded }}
      className={`min-h-12 justify-center self-start rounded-full px-6 py-2 active:opacity-80 ${looks[look].button}`}
      onPress={onPress}
    >
      <Text className={`text-lg ${looks[look].text}`}>{text}</Text>
    </Pressable>
  );
}
