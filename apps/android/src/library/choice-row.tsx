import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";

const looks = {
  filled: {
    rowClassName: "gap-2",
    className: "rounded-full px-5",
    chosen: { className: "bg-primary", textClassName: "text-primary-foreground" },
    other: { className: "bg-secondary", textClassName: "text-foreground" },
  },
  // For tabs inside a tab.
  underline: {
    rowClassName: "-mx-2",
    className: "border-b-2 px-2",
    chosen: { className: "border-primary", textClassName: "font-bold text-foreground" },
    other: { className: "border-transparent", textClassName: "text-muted-foreground" },
  },
} as const;

/** A few options side by side, of which one is chosen. They change what the screen shows. */
export function ChoiceRow<Value extends string>({
  name,
  look = "filled",
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly look?: keyof typeof looks;
  readonly value: Value | undefined;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  const { rowClassName, className, chosen: chosenLook, other: otherLook } = looks[look];
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={name}
      className={`flex-row flex-wrap ${rowClassName}`}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        const colors = chosen ? chosenLook : otherLook;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: chosen }}
            className={`min-h-12 justify-center py-2 active:opacity-80 ${className} ${colors.className}`}
            onPress={() => onChange(option.value)}
          >
            <Text className={`text-body ${colors.textClassName}`}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
