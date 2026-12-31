import { Trans, useLingui } from "@lingui/react/macro";
import type {
  RunningSourceConnection,
  SourceDetails,
  SourceFailure,
  SourceKind,
} from "@soundfold/core";
import { sourceRemoval, sourceSignInError } from "@soundfold/text";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { focusPage, Page } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { RemovalDialog } from "./removal-dialog.tsx";
import { useSource } from "./use-source.ts";

const fieldClassName =
  "mt-2 min-h-12 w-full rounded-xl border border-input bg-background px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring";

export function ConnectPage({
  kind,
  connection,
  remembered,
  onConnected,
  chooseOther,
}: ConnectProps & {
  readonly chooseOther: () => void;
}) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);
  useEffect(focusPage, []);
  return (
    <Page
      name={remembered ? t`Sign in again` : t`Connect a Source`}
      intro={
        kind === "music"
          ? t`Connect to your Navidrome server.`
          : t`Connect to your Audiobookshelf server.`
      }
    >
      <ConnectForm
        kind={kind}
        connection={connection}
        remembered={remembered}
        onConnected={onConnected}
        pending={pending}
        setPending={setPending}
      />
      <div className="mt-5">
        <Button variant="secondary" onClick={chooseOther} disabled={pending}>
          {kind === "music" ? t`Connect Audiobookshelf` : t`Connect Navidrome`}
        </Button>
      </div>
    </Page>
  );
}

type ConnectProps = {
  readonly kind: SourceKind;
  readonly connection: RunningSourceConnection;
  readonly remembered: SourceDetails | undefined;
  readonly onConnected: () => void;
};

export function ConnectForm({
  kind,
  connection,
  remembered,
  onConnected,
  pending,
  setPending,
}: ConnectProps & {
  readonly pending: boolean;
  readonly setPending: (pending: boolean) => void;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const { state } = useSource(kind);
  const [address, setAddress] = useState(remembered?.address ?? "");
  const [username, setUsername] = useState(remembered?.username ?? "");
  const [usePassword, setUsePassword] = useState(false);
  const passwordMode = kind === "books-and-shows" || usePassword;
  const [secret, setSecret] = useState("");
  const [failure, setFailure] = useState<SourceFailure["reason"]>();
  const [confirmedAddress, setConfirmedAddress] = useState<string>();
  const [httpsRequired, setHttpsRequired] = useState(false);

  const consent = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!pending && failure === "http-confirmation-required") consent.current?.focus();
  }, [pending, failure]);

  const submit = useRef<HTMLButtonElement>(null);

  /** `replaces` is the account whose data the listener agreed to remove. */
  async function connect(replaces?: SourceDetails) {
    if (pending || !secret) return;
    if (location.protocol === "https:" && /^http:\/\//iu.test(address.trim())) {
      setHttpsRequired(true);
      return;
    }
    setFailure(undefined);
    setPending(true);
    const result = await run(
      connection.signIn(
        address,
        passwordMode
          ? { kind: "password", username, password: Redacted.make(secret) }
          : { kind: "api-key", key: Redacted.make(secret) },
        confirmedAddress,
        replaces,
      ),
    );
    if (Result.isFailure(result)) {
      setFailure(result.failure.reason);
      setPending(false);
    } else {
      setSecret("");
      onConnected();
    }
  }

  const cleartextConsent = t`I confirm that ${address} is my local server and want to connect without HTTPS.`;
  return (
    <form
      className="mt-section grid max-w-md gap-5"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void connect();
      }}
    >
      <fieldset disabled={pending} className="grid gap-5">
        <label className="text-body">
          <Trans>Server address</Trans>
          <input
            className={fieldClassName}
            type="url"
            autoComplete="url"
            required
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setConfirmedAddress(undefined);
              setFailure(undefined);
              setHttpsRequired(false);
            }}
          />
        </label>
        {kind === "music" && (
          <label className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={passwordMode}
              onChange={(event) => {
                setUsePassword(event.target.checked);
                setSecret("");
                setFailure(undefined);
              }}
            />
            <Trans>Use a password</Trans>
          </label>
        )}
        {passwordMode && (
          <label className="text-body">
            <Trans>Username</Trans>
            <input
              className={fieldClassName}
              autoComplete="username"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
        )}
        <label className="text-body">
          {passwordMode ? t`Password` : t`API key (recommended)`}
          <input
            className={fieldClassName}
            type="password"
            autoComplete={passwordMode ? "current-password" : "off"}
            required
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
          />
        </label>
        {!passwordMode && (
          <p className="text-body text-muted-foreground">
            <Trans>Create a key for Soundfold in Navidrome under Players &amp; API keys.</Trans>
          </p>
        )}
        {failure === "http-confirmation-required" && (
          <label className="flex min-h-11 items-start gap-3 text-body">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-primary"
              ref={consent}
              aria-label={cleartextConsent}
              checked={confirmedAddress === address}
              onChange={(event) => setConfirmedAddress(event.target.checked ? address : undefined)}
            />
            <span className="wrap-anywhere">{cleartextConsent}</span>
          </label>
        )}
        <Button
          ref={submit}
          type="submit"
          className="justify-self-start"
          disabled={
            pending || (failure === "http-confirmation-required" && confirmedAddress !== address)
          }
        >
          {pending ? t`Connecting…` : t`Connect`}
        </Button>
      </fieldset>
      <div role="alert" className="text-body text-destructive">
        {httpsRequired
          ? t`Use an HTTPS server address when Soundfold is hosted over HTTPS.`
          : failure && sourceSignInError(failure, kind, location.origin)}
      </div>
      {failure === "replacement-confirmation-required" && state && (
        <RemovalDialog
          words={sourceRemoval(kind, state, true)}
          confirm={() => void connect(remembered)}
          close={() => setFailure(undefined)}
          focusAfter={submit}
        />
      )}
    </form>
  );
}
