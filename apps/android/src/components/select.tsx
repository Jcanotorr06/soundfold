import { useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "./icon.tsx";
import { Menu } from "./menu.tsx";
import { Text } from "./text.tsx";

const looks = {
  default: { className: "min-h-12 ps-5 pe-3" },
  // For the order of a list. It is drawn smaller than the area that responds to a tap. One line at
  // the normal text size fills its height, so that it grows with any larger text.
  sort: { className: "min-h-9 py-[5px] ps-3.5 pe-4" },
} as const;

/** A button with the chosen value on it, which opens the others. */
export function Select<Value extends string | number>({
  name,
  look = "default",
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly look?: keyof typeof looks;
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
        className="min-h-12 justify-center"
        onPress={() => setOpen(true)}
      >
        {({ pressed }) => (
          <View
            className={`flex-row items-center gap-2 rounded-full border border-input ${looks[look].className} ${pressed ? "bg-secondary" : ""}`}
          >
            {look === "sort" && <Icon name="arrowsDownUp" size={16} />}
            <Text className="shrink text-body text-foreground tabular-nums">{chosen}</Text>
            {look === "default" && <Icon name="caretDown" />}
          </View>
        )}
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
