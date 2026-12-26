import { Trans } from "@lingui/react/macro";
import type { MusicConnectionState } from "@soundfold/core";
import { useSyncExternalStore } from "react";

import { activeTab } from "../start-up.ts";

export function ConnectedSource() {
  const tab = useSyncExternalStore(activeTab.state.subscribe, activeTab.state.getState);
  return tab.status === "active" ? <Source connection={tab.running.connection} /> : null;
}

function Source({ connection }: { readonly connection: MusicConnectionState }) {
  const { source, storageUnavailable } = useSyncExternalStore(
    connection.state.subscribe,
    connection.state.getState,
  );
  if (!source) return null;
  return (
    <section className="mt-section wrap-anywhere">
      <h2 className="text-heading">
        <Trans>Sources</Trans>
      </h2>
      <p className="mt-2 text-body">
        <Trans>Navidrome · {source.username}</Trans>
      </p>
      <p className="text-body text-muted-foreground">{source.address}</p>
      {storageUnavailable && (
        <p className="text-body text-muted-foreground">
          <Trans>This browser couldn't remember the server address and account name.</Trans>
        </p>
      )}
    </section>
  );
}
