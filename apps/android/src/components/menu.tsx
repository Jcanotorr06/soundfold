import { useLingui } from "@lingui/react/macro";
import { backdrop, basePalette, colorVariables } from "@soundfold/design";
import { type ReactNode, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { useMotion } from "../device-settings.ts";
import { useTheme } from "../settings/use-theme.ts";
import { Icon } from "./icon.tsx";
import { Text } from "./text.tsx";

export type MenuItem = {
  readonly name: string;
  /** Tells apart items that can have the same name. */
  readonly id?: string;
  /** For a menu that chooses one of its items: whether this is the one. */
  readonly checked?: boolean;
  readonly destructive?: boolean;
} & (
  | { readonly onPress: () => void }
  /** Opens a list of its own in the place of the menu. Back returns to the menu. */
  | { readonly items: ReadonlyArray<MenuItem> }
);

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

/** A list to choose from, over the lower part of the screen. */
export function Menu({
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
  const [opened, openItem] = useState<{
    readonly name: string;
    readonly items: ReadonlyArray<MenuItem>;
  }>();
  const shown = opened ?? { name, items };
  return (
    <Modal
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={motion ? "fade" : "none"}
      onRequestClose={() => (opened ? openItem(undefined) : close())}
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
              <Text
                accessibilityRole="header"
                // Says what the list is for once it takes the place of the menu.
                accessibilityLiveRegion={opened ? "polite" : "none"}
                className="mb-2 text-title text-foreground"
              >
                {shown.name}
              </Text>
              {shown.items.map((item) => (
                <Pressable
                  key={item.id ?? item.name}
                  accessibilityRole={item.checked === undefined ? "menuitem" : "radio"}
                  accessibilityLabel={item.name}
                  accessibilityState={{
                    ...("items" in item ? { expanded: false } : {}),
                    ...(item.checked === undefined ? {} : { checked: item.checked }),
                  }}
                  className="-mx-3 min-h-12 flex-row items-center justify-between gap-4 rounded-xl px-3 py-2 active:bg-secondary"
                  onPress={() => {
                    if ("items" in item) {
                      openItem(item);
                      return;
                    }
                    close();
                    item.onPress();
                  }}
                >
                  <Text
                    className={`shrink text-body ${item.destructive ? "text-destructive" : "text-foreground"}`}
                  >
                    {item.name}
                  </Text>
                  {item.checked === true && <Icon name="check" color="--primary" />}
                  {"items" in item && (
                    <View className="-rotate-90 rtl:rotate-90">
                      <Icon name="caretDown" />
                    </View>
                  )}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </ScopedVariables>
    </Modal>
  );
}
