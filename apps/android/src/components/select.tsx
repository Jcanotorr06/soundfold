import { useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "./icon.tsx";
import { Menu } from "./menu.tsx";
import { Text } from "./text.tsx";

/** A button with the chosen value on it, which opens the others. */
export function Select<Value extends string | number>({
  name,
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value)?.label ?? "";
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${chosen}`}
        accessibilityState={{ expanded: isOpen }}
        className="min-h-12 flex-row items-center gap-2 rounded-full border border-input ps-5 pe-3 active:bg-secondary"
        onPress={() => setOpen(true)}
      >
        <Text className="text-body text-foreground tabular-nums">{chosen}</Text>
        <Icon name="caretDown" />
      </Pressable>
      {isOpen && (
        <Menu
          name={name}
          items={options.map((option) => ({
            name: option.label,
            checked: option.value === value,
            onPress: () => onChange(option.value),
          }))}
          close={() => setOpen(false)}
        />
      )}
    </View>
  );
}
