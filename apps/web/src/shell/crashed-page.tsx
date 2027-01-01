import { Trans, useLingui } from "@lingui/react/macro";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { flushSync } from "react-dom";

import { Button } from "#components/ui/button.tsx";

import { ExportDiagnostics } from "../settings/export-diagnostics.tsx";
import { focusPage, Page } from "./page.tsx";

/**
 * Stands in place of a page that couldn't be drawn. The core runs on, so Reload draws the page again
 * instead of reloading the app, which would stop playback and lose the sign-in.
 */
export function CrashedPage({ reset }: Pick<ErrorComponentProps, "reset">) {
  const { t } = useLingui();
  // What had focus has gone.
  useEffect(focusPage, []);
  return (
    <Page name={t`Something went wrong`} intro={t`This page stopped working.`}>
      <div className="mt-section flex flex-col items-start gap-4">
        <Button
          onClick={() => {
            flushSync(reset);
            focusPage();
          }}
        >
          <Trans>Reload</Trans>
        </Button>
        <ExportDiagnostics />
      </div>
    </Page>
  );
}
