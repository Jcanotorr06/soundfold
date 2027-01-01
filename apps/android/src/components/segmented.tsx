import { Pressable, View } from "react-native";

import { Text } from "./text.tsx";

/** A few short choices side by side. */
export function Segmented<Value extends string>({
  name,
  value,
  options,
  disabled,
  onChange,
}: {
  readonly name: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly disabled: boolean;
  readonly onChange: (value: Value) => void;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={name}
      className="flex-row flex-wrap gap-1 rounded-xl bg-secondary p-1"
    >
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            className={`min-h-12 grow basis-28 items-center justify-center rounded-lg px-3 py-1 active:opacity-80 disabled:opacity-50 ${checked ? "bg-background" : ""}`}
          >
            <Text
              className={`text-body ${checked ? "font-bold text-foreground" : "text-muted-foreground"}`}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
