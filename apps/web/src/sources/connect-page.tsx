import { Trans, useLingui } from "@lingui/react/macro";
import {
  lacksScheme,
  type RunningSourceConnection,
  type SourceDetails,
  type SourceFailure,
  type SourceKind,
} from "@soundfold/core";
import { sourceName, sourceRemoval, sourceSignInError } from "@soundfold/text";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import { RadioGroup, RadioGroupSegment } from "#components/ui/radio-group.tsx";
import { Wordmark } from "#components/wordmark.tsx";
import { focusPage } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { RemovalDialog } from "./removal-dialog.tsx";
import { SourceTile } from "./source-tile.tsx";
import { useSource } from "./use-source.ts";

const fieldClassName =
  "mt-2 min-h-12 w-full rounded-xl border border-input bg-background px-3 py-2 text-body placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring";

/** One narrow column, also in a wide window. */
const columnClassName = "mx-auto max-w-md px-gutter py-16 wrap-anywhere";
/** At large text in a narrow window, the headings stop growing before the longest word would break. */
const displayClassName =
  "text-display text-balance outline-none [--text-display:min(3rem,calc((100vw-2*var(--spacing-gutter))/4.8))]";
const headingClassName =
  "text-heading text-balance outline-none [--text-heading:min(2rem,calc((100vw-2*var(--spacing-gutter))/7.8))]";

const sourceKinds: ReadonlyArray<SourceKind> = ["music", "books-and-shows"];

/** What someone without a connected Source sees first. */
export function WelcomePage({
  remembered,
  choose,
}: {
  /** The accounts to sign in to again. */
  readonly remembered: Readonly<Record<SourceKind, SourceDetails | undefined>>;
  readonly choose: (kind: SourceKind) => void;
}) {
  const { t } = useLingui();
  const isBack = sourceKinds.some((kind) => remembered[kind]);
  useEffect(focusPage, []);
  return (
    <main className={columnClassName}>
      <title>{t`Soundfold`}</title>
      <Wordmark />
      <h1 tabIndex={-1} className={`mt-16 ${displayClassName}`}>
        {isBack ? t`Welcome back.` : t`All your audio, together.`}
      </h1>
      <p className="mt-3 text-title text-muted-foreground">
        {isBack ? t`Sign in again to keep listening.` : t`Connect a server to start listening.`}
      </p>
      <div className="@container mt-section grid gap-3">
        {sourceKinds.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => choose(kind)}
            className="flex items-center gap-4 rounded-2xl border bg-card p-4 @max-[16rem]:px-2 text-start text-body transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
          >
            {/* At large text in a narrow window, the names need its room. */}
            <span className="@max-[16rem]:hidden">
              <SourceTile kind={kind} />
            </span>
            <span className="min-w-0 grow">
              <span className="block">{sourceName(kind)}</span>{" "}
              <span className="block text-caption text-muted-foreground">
                {remembered[kind]?.username ??
                  (kind === "music" ? t`Music` : t`Audiobooks & podcasts`)}
              </span>
            </span>
            <Icon
              name="caretRight"
              className="size-5 shrink-0 text-muted-foreground @max-[16rem]:hidden"
            />
          </button>
        ))}
      </div>
      <p className="mt-5 text-center text-caption text-muted-foreground">
        {isBack ? t`You can sign in to the other one later.` : t`You can add another source later.`}
      </p>
    </main>
  );
}

/** Connects one Source, or signs in to it again. */
export function ConnectPage({
  kind,
  connection,
  remembered,
  onConnected,
  back,
}: ConnectProps & {
  /** Goes to the choice of a Source. */
  readonly back: () => void;
}) {
  const { t } = useLingui();
  const [pending, setPending] = useState(false);
  useEffect(focusPage, []);
  const name = sourceName(kind);
  const heading = remembered ? t`Sign in again to ${name}` : t`Connect ${name}`;
  return (
    <main className={columnClassName}>
      <title>{t`${heading} · Soundfold`}</title>
      <div className="-ms-3">
        <Button variant="ghost" aria-label={t`Back to Sources`} disabled={pending} onClick={back}>
          <Icon name="arrowLeft" data-icon="inline-start" />
          <Trans>Sources</Trans>
        </Button>
      </div>
      <div className="mt-5">
        <SourceTile kind={kind} />
      </div>
      <h1 tabIndex={-1} className={`mt-4 ${headingClassName}`}>
        {heading}
      </h1>
      <ConnectForm
        kind={kind}
        connection={connection}
        remembered={remembered}
        onConnected={onConnected}
        pending={pending}
        setPending={setPending}
      />
    </main>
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
  const [authentication, help] = [useId(), useId()];
  const canConnect =
    Boolean(address.trim() && secret && (!passwordMode || username.trim())) &&
    !pending &&
    (failure !== "http-confirmation-required" || confirmedAddress === address);

  /** `replaces` is the account whose data the listener agreed to remove. */
  async function connect(replaces?: SourceDetails) {
    if (!canConnect) return;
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

  const isHostedSecurely = location.protocol === "https:";
  const message = httpsRequired
    ? t`Use an HTTPS server address when Soundfold is hosted over HTTPS.`
    : failure &&
      sourceSignInError(failure, kind, {
        browserOrigin: location.origin,
        isHttpsAssumed: !isHostedSecurely && lacksScheme(address),
      });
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
            // A browser refuses an address without a scheme in a field of the type "url".
            inputMode="url"
            autoCapitalize="none"
            autoComplete="url"
            spellCheck={false}
            placeholder={
              kind === "music" ? "https://music.example.com" : "https://books.example.com"
            }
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
          <div className="text-body">
            <span id={authentication}>
              <Trans>Authentication</Trans>
            </span>
            <RadioGroup<boolean>
              variant="segmented"
              aria-labelledby={authentication}
              className="mt-2"
              disabled={pending}
              value={usePassword}
              onValueChange={(chosen) => {
                setUsePassword(chosen);
                setSecret("");
                setFailure(undefined);
              }}
            >
              <RadioGroupSegment value={false}>
                <Trans>API key</Trans>
              </RadioGroupSegment>
              <RadioGroupSegment value>
                <Trans>Password</Trans>
              </RadioGroupSegment>
            </RadioGroup>
          </div>
        )}
        {passwordMode && (
          <label className="text-body">
            <Trans>Username</Trans>
            <input
              className={fieldClassName}
              autoCapitalize="none"
              autoComplete="username"
              placeholder={t`Your username`}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
        )}
        <div>
          <label className="text-body">
            {passwordMode ? t`Password` : t`API key`}
            <input
              className={fieldClassName}
              type="password"
              autoComplete={passwordMode ? "current-password" : "off"}
              placeholder={passwordMode ? t`Your password` : t`Paste your API key`}
              aria-describedby={passwordMode ? undefined : help}
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          </label>
          {!passwordMode && (
            <p id={help} className="mt-2 text-caption text-muted-foreground">
              <Trans>Recommended. Create a key in Navidrome under Players &amp; API keys.</Trans>
            </p>
          )}
        </div>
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
        <div>
          {/* Always there, because a screen reader announces only what changes inside it. */}
          <div role="alert" className="text-body text-destructive">
            {message !== undefined && <p className="pb-5">{message}</p>}
          </div>
          <Button
            ref={submit}
            type="submit"
            variant={canConnect || pending ? "default" : "secondary"}
            className="w-full"
            disabled={!canConnect}
          >
            {pending ? t`Connecting…` : t`Connect`}
          </Button>
        </div>
      </fieldset>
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
