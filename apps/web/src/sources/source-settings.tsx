import { Trans, useLingui } from "@lingui/react/macro";
import type { SourceKind, SourceStatus } from "@soundfold/core";
import { sourceSettingsStatus } from "@soundfold/text";
import { useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectForm } from "./connect-page.tsx";
import { ServerLibraries } from "./server-libraries.tsx";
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

/** Whether the Source can be reached, and when it last was. */
export function SourceState({
  kind,
  state,
}: {
  readonly kind: SourceKind;
  readonly state: SourceStatus;
}) {
  const { message, last } = sourceSettingsStatus(kind, state, window.location.origin);
  return (
    <div className="text-body text-muted-foreground">
      <p aria-live="polite">{message}</p>
      <p>{last}</p>
    </div>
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
          <SourceState kind={kind} state={state} />
          {status.edits && <p>{status.edits}</p>}
          {status.positions && <p>{status.positions}</p>}
        </div>
      )}
      <Button
        variant="secondary"
        className="mt-2"
        aria-label={source ? status?.retryLabel : undefined}
        aria-expanded={source ? undefined : editing}
        onClick={() => (source ? void run(connection.retry) : setEditing(!editing))}
        disabled={!source && pending}
      >
        {source ? t`Try again` : editing ? t`Cancel ${name} sign-in` : button}
      </Button>
      {!source && editing && (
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
      {source && <ServerLibraries kind={kind} />}
      {source && storageUnavailable && (
        <p className="text-body text-muted-foreground">
          <Trans>This browser couldn't remember the server address and account name.</Trans>
        </p>
      )}
    </div>
  );
}
