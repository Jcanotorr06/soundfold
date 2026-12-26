import { Trans, useLingui } from "@lingui/react/macro";
import type { MusicConnectionState, SourceFailure } from "@soundfold/core";
import { sourceSignInError } from "@soundfold/text";
import { useNavigate } from "@tanstack/react-router";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Button } from "#components/ui/button.tsx";
import { focusPage, Page } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";

const fieldClassName =
  "mt-2 min-h-12 w-full rounded-xl border border-input bg-background px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring";

export function ConnectPage({
  connection,
  remembered,
}: {
  readonly connection: MusicConnectionState;
  readonly remembered: ReturnType<MusicConnectionState["state"]["getState"]>["remembered"];
}) {
  const { t } = useLingui();
  const navigate = useNavigate();
  const run = useCommand();
  const [address, setAddress] = useState(remembered?.address ?? "");
  const [username, setUsername] = useState(remembered?.username ?? "");
  const [passwordMode, setPasswordMode] = useState(false);
  const [secret, setSecret] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SourceFailure["reason"]>();
  const [confirmedAddress, setConfirmedAddress] = useState<string>();
  const [httpsRequired, setHttpsRequired] = useState(false);

  const consent = useRef<HTMLInputElement>(null);
  useEffect(focusPage, []);
  useEffect(() => {
    if (!pending && failure === "http-confirmation-required") consent.current?.focus();
  }, [pending, failure]);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
          ? { kind: "password", username: username.trim(), password: Redacted.make(secret) }
          : { kind: "api-key", key: Redacted.make(secret.trim()) },
        confirmedAddress,
      ),
    );
    if (Result.isFailure(result)) {
      setFailure(result.failure.reason);
      setPending(false);
    } else {
      setSecret("");
      if (!remembered) await navigate({ to: "/", replace: true });
    }
  }

  const cleartextConsent = t`I confirm that ${address} is my local server and want to connect without HTTPS.`;
  const heading = remembered ? t`Sign in again` : t`Connect a Source`;
  return (
    <Page name={heading} intro={t`Connect to your Navidrome server.`}>
      <form className="mt-section grid max-w-md gap-5" onSubmit={(event) => void connect(event)}>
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
          <label className="flex min-h-11 items-center gap-3 text-body">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={passwordMode}
              onChange={(event) => {
                setPasswordMode(event.target.checked);
                setSecret("");
                setFailure(undefined);
              }}
            />
            <Trans>Use a password</Trans>
          </label>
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
                onChange={(event) =>
                  setConfirmedAddress(event.target.checked ? address : undefined)
                }
              />
              <span className="wrap-anywhere">{cleartextConsent}</span>
            </label>
          )}
          <Button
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
            : failure && sourceSignInError(failure, "browser")}
        </div>
      </form>
    </Page>
  );
}
