import { Stack } from "expo-router";

/**
 * Library, Search and Settings each have the library's pages, so that Android's back button returns to where
 * one was opened. An address without a tab in it opens in the one that is shown, or else in the library. This puts
 * the start of the tab behind a page that was opened from a link.
 */
export const unstable_settings = {
  anchor: "library/index",
  search: { anchor: "search" },
  settings: { anchor: "settings/index" },
};

export default function LibraryPagesLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
