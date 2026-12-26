import { useLingui } from "@lingui/react/macro";

import { Screen } from "./screen.tsx";

export function SearchScreen() {
  const { t } = useLingui();
  return <Screen heading={t`Search`} intro={t`There is nothing to search yet.`} />;
}
