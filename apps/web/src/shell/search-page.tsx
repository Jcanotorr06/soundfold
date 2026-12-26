import { useLingui } from "@lingui/react/macro";

import { Page } from "./page.tsx";

/** Until there is something to search. */
export function SearchPage() {
  const { t } = useLingui();
  return <Page name={t`Search`} intro={t`There is nothing to search yet.`} />;
}
