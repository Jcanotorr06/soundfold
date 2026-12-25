import "../styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaListener } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";

export default function RootLayout() {
  return (
    <I18nProvider i18n={i18n}>
      <SafeAreaListener onChange={({ insets }) => Uniwind.updateInsets(insets)}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }} />
      </SafeAreaListener>
    </I18nProvider>
  );
}
