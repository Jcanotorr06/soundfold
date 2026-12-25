import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-3xl px-gutter py-16">
      <h1 className="text-display text-balance">
        <Trans>There is no page here</Trans>
      </h1>
      <p className="mt-4 mb-section text-title text-muted-foreground">
        <Trans>The address may be mistyped, or the page may have moved.</Trans>
      </p>
      <Link to="/" className={buttonVariants()}>
        <Trans>Go to Home</Trans>
      </Link>
    </main>
  );
}
