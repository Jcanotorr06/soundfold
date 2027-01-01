import { backdrop, basePalette, colorVariables } from "@soundfold/design";
import type { ReactNode } from "react";
import { Modal, ScrollView, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { useTheme } from "../settings/use-theme.ts";
import { Text } from "./text.tsx";

/** A card over the screen, which scrolls if large text makes it too tall. */
export function Dialog({
  title,
  close,
  children,
}: {
  readonly title: string;
  readonly close: () => void;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <ScopedVariables variables={colorVariables(basePalette[theme])}>
        <View
          className="flex-1 justify-center px-gutter py-safe-offset-4"
          style={{ backgroundColor: backdrop }}
        >
          <View className="w-full max-w-md shrink self-center rounded-2xl border border-border bg-card">
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="p-6">
              <Text accessibilityRole="header" className="text-title text-foreground">
                {title}
              </Text>
              {children}
            </ScrollView>
          </View>
        </View>
      </ScopedVariables>
    </Modal>
  );
}
