import { useLingui } from "@lingui/react/macro";

import { Screen } from "./screen.tsx";

// The screens that the navigation leads to, until each one has something to show.

export function LibraryScreen() {
  const { t } = useLingui();
  return <Screen heading={t`Library`} intro={t`What is on your servers will appear here.`} />;
}

export function SearchScreen() {
  const { t } = useLingui();
  return <Screen heading={t`Search`} intro={t`There is nothing to search yet.`} />;
}

export function SettingsScreen() {
  const { t } = useLingui();
  return <Screen heading={t`Settings`} intro={t`There is nothing to set yet.`} />;
}
