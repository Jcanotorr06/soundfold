import { useLingui } from "@lingui/react/macro";
import { backdrop, basePalette, colorVariables } from "@soundfold/design";
import { type ReactNode, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { useMotion } from "../device-settings.ts";
import { useTheme } from "../settings/use-theme.ts";
import { Icon } from "./icon.tsx";
import { Text } from "./text.tsx";

export interface MenuItem {
  readonly name: string;
  readonly onPress: () => void;
}

/**
 * An item with a menu, on the button after it. What `children` draws opens the same menu when it is
 * held.
 */
export function WithMenu({
  name,
  items,
  className,
  belowCover = false,
  children,
}: {
  /** What the menu is for, such as a title. */
  readonly name: string;
  /** Asked for once the menu opens, because a list draws many rows and opens few. */
  readonly items: () => ReadonlyArray<MenuItem>;
  readonly className: string;
  /** Puts the button beside the text under a square cover, instead of after everything. */
  readonly belowCover?: boolean;
  readonly children?: (openMenu: () => void) => ReactNode;
}) {
  const { t } = useLingui();
  const [isOpen, setOpen] = useState(false);
  const open = () => setOpen(true);
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t`More for ${name}`}
      className="-me-3 size-12 items-center justify-center rounded-full active:bg-secondary"
      onPress={open}
    >
      <Icon name="dotsThreeVertical" />
    </Pressable>
  );
  return (
    <View className={className}>
      {children?.(open)}
      {belowCover ? (
        <View pointerEvents="box-none" className="absolute inset-x-0 top-0 items-end">
          <View pointerEvents="none" className="aspect-square w-full" />
          {button}
        </View>
      ) : (
        button
      )}
      {isOpen && <Menu name={name} items={items()} close={() => setOpen(false)} />}
    </View>
  );
}

function Menu({
  name,
  items,
  close,
}: {
  readonly name: string;
  readonly items: ReadonlyArray<MenuItem>;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  const theme = useTheme();
  const motion = useMotion();
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={motion ? "fade" : "none"}
      onRequestClose={close}
    >
      {/* A menu looks the same everywhere, also over the colors of a cover. */}
      <ScopedVariables variables={colorVariables(basePalette[theme])}>
        <View className="flex-1 justify-end pt-safe-offset-6">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Close the menu`}
            className="absolute inset-0"
            style={{ backgroundColor: backdrop }}
            onPress={close}
          />
          <View className="shrink rounded-t-3xl border border-b-0 border-border bg-card">
            <ScrollView contentContainerClassName="px-gutter pt-6 pb-safe-offset-4">
              <Text accessibilityRole="header" className="mb-2 text-title text-foreground">
                {name}
              </Text>
              {items.map((item) => (
                <Pressable
                  key={item.name}
                  accessibilityRole="menuitem"
                  accessibilityLabel={item.name}
                  className="-mx-3 min-h-12 justify-center rounded-xl px-3 py-2 active:bg-secondary"
                  onPress={() => {
                    close();
                    item.onPress();
                  }}
                >
                  <Text className="text-body text-foreground">{item.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </ScopedVariables>
    </Modal>
  );
}
