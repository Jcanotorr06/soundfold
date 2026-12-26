import { useLingui } from "@lingui/react/macro";

import { Page } from "./page.tsx";

// The pages that the navigation leads to, until each one has something to show.

export function LibraryPage() {
  const { t } = useLingui();
  return <Page name={t`Library`} intro={t`What is on your servers will appear here.`} />;
}

export function SearchPage() {
  const { t } = useLingui();
  return <Page name={t`Search`} intro={t`There is nothing to search yet.`} />;
}

export function SettingsPage() {
  const { t } = useLingui();
  return <Page name={t`Settings`} intro={t`There is nothing to set yet.`} />;
}
