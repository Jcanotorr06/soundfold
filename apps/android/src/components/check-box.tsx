import { Pressable, View } from "react-native";

import { Text } from "./text.tsx";

export function CheckBox({
  label,
  checked,
  disabled = false,
  onPress,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      className="min-h-12 flex-row items-center gap-3 py-2 active:opacity-80"
    >
      <View className="size-6 shrink-0 items-center justify-center rounded-md border-2 border-input">
        {checked && <View className="size-3 rounded-sm bg-primary" />}
      </View>
      <Text className="shrink text-body text-foreground">{label}</Text>
    </Pressable>
  );
}
