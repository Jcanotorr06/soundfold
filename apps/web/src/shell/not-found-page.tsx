import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";

import { Page } from "./page.tsx";

export function NotFoundPage() {
  const { t } = useLingui();
  return (
    <Page
      name={t`There is no page here`}
      intro={t`The address may be mistyped, or the page may have moved.`}
    >
      <p className="mt-section">
        <Link to="/" className={buttonVariants()}>
          <Trans>Go to Home</Trans>
        </Link>
      </p>
    </Page>
  );
}
