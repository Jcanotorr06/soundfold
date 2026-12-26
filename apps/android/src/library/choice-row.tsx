import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";

/** A few options side by side, of which one is chosen. */
export function ChoiceRow<Value extends string>({
  name,
  kind,
  value,
  options,
  onChange,
}: {
  readonly name: string;
  /** Tabs change what the screen shows. Radio buttons change how. */
  readonly kind: "tab" | "radio";
  readonly value: Value | undefined;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  return (
    <View
      accessibilityRole={kind === "tab" ? "tablist" : "radiogroup"}
      accessibilityLabel={name}
      className="flex-row flex-wrap gap-2"
    >
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole={kind}
            accessibilityLabel={option.label}
            accessibilityState={kind === "tab" ? { selected: chosen } : { checked: chosen }}
            className={`min-h-12 justify-center rounded-full px-5 py-2 active:opacity-80 ${chosen ? "bg-primary" : "bg-secondary"}`}
            onPress={() => onChange(option.value)}
          >
            <Text className={`text-body ${chosen ? "text-primary-foreground" : "text-foreground"}`}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
