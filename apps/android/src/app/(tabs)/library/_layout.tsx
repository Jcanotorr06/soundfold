import { Stack } from "expo-router";

// Puts the library behind an album that was opened from a link, for Android's back button.
export const unstable_settings = { initialRouteName: "index" };

export default function LibraryLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
