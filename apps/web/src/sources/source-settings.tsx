import { Trans, useLingui } from "@lingui/react/macro";
import { accountOf, type SourceKind, type SourceStatus } from "@soundfold/core";
import { sourceRemoval, sourceSettingsStatus } from "@soundfold/text";
import * as Result from "effect/Result";
import { useRef, useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { announce } from "../shell/announcer.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectForm } from "./connect-page.tsx";
import { RemovalDialog } from "./removal-dialog.tsx";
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
  const [removal, setRemoval] = useState<"asking" | "removing" | "failed">();
  const first = useRef<HTMLButtonElement>(null);
  if (!connection || !state) return null;

  const { source, remembered, storageUnavailable } = state;
  const name = kind === "music" ? t`Navidrome` : t`Audiobookshelf`;
  const account = accountOf(state);
  const status = account && sourceSettingsStatus(kind, state, window.location.origin);
  const button = remembered ? t`Sign in again to ${name}` : t`Connect ${name}`;
  const words = sourceRemoval(kind, state);
  const disconnect = async () => {
    setRemoval("removing");
    const result = await run(connection.disconnect);
    if (Result.isFailure(result)) return setRemoval("failed");
    setRemoval(undefined);
    setEditing(false);
    announce(words.done);
  };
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
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          ref={first}
          variant="secondary"
          aria-label={source ? status?.retryLabel : undefined}
          aria-expanded={source ? undefined : editing}
          onClick={() => (source ? void run(connection.retry) : setEditing(!editing))}
          disabled={!source && pending}
        >
          {source ? t`Try again` : editing ? t`Cancel ${name} sign-in` : button}
        </Button>
        {account && (
          <Button
            variant="destructive"
            aria-label={words.action}
            aria-haspopup="dialog"
            disabled={pending}
            onClick={() => setRemoval("asking")}
          >
            <Trans>Disconnect</Trans>
          </Button>
        )}
      </div>
      {removal && (
        <RemovalDialog
          words={words}
          pending={removal === "removing"}
          failed={removal === "failed"}
          confirm={() => void disconnect()}
          close={() => setRemoval(undefined)}
          focusAfter={first}
        />
      )}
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
