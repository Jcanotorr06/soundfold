import { Trans, useLingui } from "@lingui/react/macro";
import { accountOf, type SourceKind } from "@soundfold/core";
import { sourceName, sourceRemoval, sourceSettingsStatus } from "@soundfold/text";
import { Navigate, useNavigate } from "@tanstack/react-router";
import * as Result from "effect/Result";
import { type ReactNode, useRef, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { givesWayClassName, SettingsFrame } from "../settings/settings-parts.tsx";
import { announce } from "../shell/announcer.tsx";
import { headingClassName } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { ConnectPage } from "./connect-page.tsx";
import { type Removal, RemovalDialog } from "./removal-dialog.tsx";
import { ServerLibraries } from "./server-libraries.tsx";
import { sourcePaths } from "./source-paths.ts";
import { SourceStatusLine } from "./source-status.tsx";
import { SourceTile } from "./source-tile.tsx";
import { useSource } from "./use-source.ts";

/** Everything about one server: how it is doing, its account, what waits for it, and the way out. */
export function SourcePage({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const run = useCommand();
  const navigate = useNavigate();
  const { connection, state } = useSource(kind);
  const [removal, setRemoval] = useState<Removal>();
  const disconnectButton = useRef<HTMLButtonElement>(null);
  if (!connection || !state) return null;
  const account = accountOf(state);
  // Also once it has been disconnected.
  if (!account) return <Navigate to="/settings" replace />;

  const name = sourceName(kind);
  const failure = state.reachability?.failure;
  const { message, reachedAt, waiting } = sourceSettingsStatus(kind, state, location.origin);
  const words = sourceRemoval(kind, state);
  const disconnect = async () => {
    setRemoval("removing");
    const result = await run(connection.disconnect);
    if (Result.isFailure(result)) return setRemoval("failed");
    setRemoval(undefined);
    announce(words.done);
  };
  const action = !state.source
    ? t`Sign in again`
    : failure === undefined
      ? t`Check connection`
      : t`Try again`;
  return (
    <SettingsFrame
      name={name}
      above={
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <SourceTile kind={kind} />
          <div className="min-w-0">
            <h1 tabIndex={-1} className={headingClassName}>
              {name}
            </h1>
            <div aria-live="polite" className="text-body">
              <SourceStatusLine state={state} />
            </div>
          </div>
        </div>
      }
    >
      <div aria-live="polite" className="text-body">
        {failure !== undefined && <p className="mt-5">{message}</p>}
      </div>
      <div className="@container mt-5">
        {/* One button, so it keeps focus when what it does changes. */}
        <Button
          variant={state.source ? "secondary" : "default"}
          onClick={() =>
            state.source
              ? void run(connection.retry)
              : void navigate({ to: sourcePaths[kind].signIn })
          }
        >
          {state.source && (
            <Icon name="arrowsClockwise" data-icon="inline-start" className={givesWayClassName} />
          )}
          {action}
        </Button>
      </div>
      <Facts
        name={t`Connection`}
        facts={[
          [t`Account`, account.username],
          [t`Server address`, account.address],
          [t`Last reached`, reachedAt],
        ]}
      />
      {state.source && state.storageUnavailable && (
        <p className="mt-3 text-caption text-muted-foreground">
          <Trans>This browser couldn't remember the server address and account name.</Trans>
        </p>
      )}
      {waiting && (
        <Facts
          name={t`Sync`}
          facts={[
            [t`Edits waiting`, waiting.edits],
            [t`Positions waiting`, waiting.positions],
          ]}
        />
      )}
      {state.source && <ServerLibraries kind={kind} />}
      <section className="@container mt-section">
        <h2 className="text-caption text-muted-foreground">
          <Trans>Manage connection</Trans>
        </h2>
        <Button
          ref={disconnectButton}
          variant="destructive-outline"
          className="mt-3 w-full"
          aria-haspopup="dialog"
          onClick={() => setRemoval("asking")}
        >
          <Icon name="linkBreak" data-icon="inline-start" className={givesWayClassName} />
          {words.action}
        </Button>
      </section>
      {removal && (
        <RemovalDialog
          words={words}
          progress={removal}
          confirm={() => void disconnect()}
          close={() => setRemoval(undefined)}
          focusAfter={disconnectButton}
        />
      )}
    </SettingsFrame>
  );
}

function Facts({
  name,
  facts,
}: {
  readonly name: string;
  readonly facts: ReadonlyArray<readonly [name: string, value: ReactNode]>;
}) {
  return (
    <section className="mt-section">
      <h2 className="mb-2 text-caption text-muted-foreground">{name}</h2>
      <dl className="divide-y divide-border border-y text-body">
        {facts.map(([fact, value]) => (
          <div key={fact} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-3">
            <dt className="text-muted-foreground">{fact}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Connects a server from Settings, or signs in to it again, in the same form as the welcome. */
export function SourceSignInPage({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const { connection, state } = useSource(kind);
  if (!connection || !state) return null;
  // Also once it has been connected.
  if (state.source) return <Navigate to="/settings" replace />;
  const { remembered } = state;
  return (
    <ConnectPage
      kind={kind}
      connection={connection}
      remembered={remembered}
      from={remembered ? sourceName(kind) : t`Settings`}
      back={() => void navigate({ to: remembered ? sourcePaths[kind].page : "/settings" })}
      onConnected={() => {}}
    />
  );
}
