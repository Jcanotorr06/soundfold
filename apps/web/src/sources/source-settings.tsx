import { Trans, useLingui } from "@lingui/react/macro";
import type { SourceKind } from "@soundfold/core";
import { sourceSettingsStatus } from "@soundfold/text";
import { useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectForm } from "./connect-page.tsx";
import { useSource } from "./use-source.ts";

export function SourceSettings() {
  return (
    <section className="mt-section wrap-anywhere">
      <h2 className="text-heading">
        <Trans>Sources</Trans>
      </h2>
      <Source kind="music" />
      <Source kind="books-and-shows" />
    </section>
  );
}

function Source({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const run = useCommand();
  const { connection, state } = useSource(kind);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  if (!connection || !state) return null;

  const { source, remembered, storageUnavailable } = state;
  const name = kind === "music" ? t`Navidrome` : t`Audiobookshelf`;
  const account = source ?? remembered;
  const status = account && sourceSettingsStatus(kind, state, window.location.origin);
  const button = remembered ? t`Sign in again to ${name}` : t`Connect ${name}`;
  return (
    <div className="mt-4">
      {account && (
        <>
          <p className="text-body">
            <Trans>
              {name} · {account.username}
            </Trans>
          </p>
          <p className="text-body text-muted-foreground">{account.address}</p>
        </>
      )}
      {status && (
        <div className="mt-2 text-body text-muted-foreground">
          <p>{status.message}</p>
          <p>{status.last}</p>
          {status.edits && <p>{status.edits}</p>}
          {status.positions && <p>{status.positions}</p>}
        </div>
      )}
      {source && status && (
        <Button
          variant="secondary"
          className="mt-2"
          aria-label={status.retryLabel}
          onClick={() => void run(connection.retry)}
        >
          <Trans>Try again</Trans>
        </Button>
      )}
      {!source && (
        <>
          <Button
            variant="secondary"
            className="mt-2"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
            disabled={pending}
          >
            {editing ? t`Cancel ${name} sign-in` : button}
          </Button>
          {editing && (
            <ConnectForm
              kind={kind}
              connection={connection}
              remembered={remembered}
              pending={pending}
              setPending={setPending}
              onConnected={() => {
                setPending(false);
                setEditing(false);
                focusPage();
              }}
            />
          )}
        </>
      )}
      {source && storageUnavailable && (
        <p className="text-body text-muted-foreground">
          <Trans>This browser couldn't remember the server address and account name.</Trans>
        </p>
      )}
    </div>
  );
}
