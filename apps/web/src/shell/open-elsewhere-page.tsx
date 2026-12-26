import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect } from "react";

import { Button } from "#components/ui/button.tsx";

import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { focusPage, Page } from "./page.tsx";

/** Takes the place of the whole app while another tab runs it. */
export function OpenElsewherePage() {
  const { t } = useLingui();
  const run = useCommand();
  // The app that was here has gone, and focus with it.
  useEffect(() => {
    const tab = activeTab.state.getState();
    if (tab.status === "elsewhere" && tab.wasHere) focusPage();
  }, []);
  return (
    <Page
      name={t`Soundfold is open in another tab`}
      intro={t`It can run in only one tab at a time.`}
    >
      <p className="mt-section">
        <Button onClick={() => void run(activeTab.takeOver)}>
          <Trans>Use it here</Trans>
        </Button>
      </p>
    </Page>
  );
}
