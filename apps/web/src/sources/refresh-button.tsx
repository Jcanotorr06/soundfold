import { useLingui } from "@lingui/react/macro";
import type { SourceKind } from "@soundfold/core";
import { useState, useSyncExternalStore } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { announce } from "../shell/announcer.tsx";
import { activeTab } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

/** Reads everything of one Source again, or of both. A failure is said where the others of that Source are. */
export function RefreshButton({ kind }: { readonly kind?: SourceKind }) {
  const { t } = useLingui();
  const run = useCommand();
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  const [isRefreshing, setIsRefreshing] = useState(false);
  if (tab.status !== "active") return null;
  const { refresh } = tab.running;
  async function start() {
    if (isRefreshing) return;
    setIsRefreshing(true);
    announce(t`Looking for changes`);
    await run(refresh(kind));
    setIsRefreshing(false);
    announce(t`Finished looking for changes`);
  }
  return (
    // Never disabled, because it would lose focus.
    <Button variant="secondary" aria-disabled={isRefreshing} onClick={() => void start()}>
      <Icon
        name="arrowsClockwise"
        data-icon="inline-start"
        className={isRefreshing ? "animate-spin motion-reduce:animate-none" : undefined}
      />
      {t`Refresh`}
    </Button>
  );
}
