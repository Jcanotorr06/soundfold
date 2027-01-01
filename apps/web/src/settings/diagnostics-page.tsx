import { Trans, useLingui } from "@lingui/react/macro";
import {
  accountOf,
  describeEntry,
  type DiagnosticsEntry,
  type RecentProblem,
  recentProblems,
  reportAddress,
  type SourceKind,
} from "@soundfold/core";
import { problemText, problemTime, sourceSettingsStatus } from "@soundfold/text";
import * as Result from "effect/Result";
import { useId, useState, useSyncExternalStore } from "react";

import { Button, buttonVariants } from "#components/ui/button.tsx";

import { useLibrary } from "../library/use-library.ts";
import { useSource } from "../sources/use-source.ts";
import { diagnostics } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { useNow } from "../use-now.ts";
import { ExportDiagnostics } from "./export-diagnostics.tsx";
import { thisApp } from "./export-facts.ts";
import { SettingsFrame } from "./settings-parts.tsx";

/** The record can have thousands. */
const AT_A_TIME = 50;

export function DiagnosticsPage() {
  const { t } = useLingui();
  const run = useCommand();
  const { entries } = useSyncExternalStore(diagnostics.state.subscribe, diagnostics.state.getState);
  const [cleared, setCleared] = useState<"done" | "failed">();
  const clear = async () => {
    setCleared(undefined);
    setCleared(Result.isSuccess(await run(diagnostics.clear)) ? "done" : "failed");
  };
  return (
    <SettingsFrame name={t`Diagnostics`}>
      <p className="mt-4 text-title text-muted-foreground">
        <Trans>What went wrong in the last 7 days. It stays on this device.</Trans>
      </p>
      <section className="mt-section">
        <h2 className="text-heading">
          <Trans>Sources</Trans>
        </h2>
        <SourceNow kind="music" />
        <SourceNow kind="books-and-shows" />
      </section>
      <Problems entries={entries} />
      <TechnicalEntries entries={entries} />
      <section className="mt-section">
        <h2 className="text-heading">
          <Trans>Get help</Trans>
        </h2>
        <p className="my-4 text-body text-muted-foreground">
          <Trans>Export the record first, and attach it to your report.</Trans>
        </p>
        <ExportDiagnostics />
        <a
          href={reportAddress(thisApp)}
          // In this tab, it would stop playback and forget the sign-in.
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "link", className: "mt-4 px-0" })}
        >
          <Trans>Report a problem</Trans>
        </a>
      </section>
      <div className="mt-section flex flex-wrap items-center gap-4">
        <Button variant="secondary" onClick={() => void clear()}>
          <Trans>Clear</Trans>
        </Button>
        {/* Always there, because a screen reader announces only what changes inside it. */}
        <output className="text-body text-muted-foreground">
          {cleared === "done" && <Trans>Cleared</Trans>}
          {cleared === "failed" && <Trans>The record couldn't be cleared.</Trans>}
        </output>
      </div>
    </SettingsFrame>
  );
}

function SourceNow({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const { state } = useSource(kind);
  if (!state || !accountOf(state)) return null;
  const { message, last } = sourceSettingsStatus(kind, state, location.origin);
  return (
    <div className="mt-4">
      <h3 className="text-title">{kind === "music" ? t`Navidrome` : t`Audiobookshelf`}</h3>
      <div className="text-body text-muted-foreground">
        <p aria-live="polite">{message}</p>
        <p>{last}</p>
      </div>
    </div>
  );
}

function Problems({ entries }: { readonly entries: ReadonlyArray<DiagnosticsEntry> }) {
  const heading = useId();
  const now = useNow();
  const [shown, setShown] = useState(AT_A_TIME);
  const problems = recentProblems(entries, (entry) => problemText(entry));
  return (
    <section className="mt-section">
      <h2 id={heading} className="text-heading">
        <Trans>Recent problems</Trans>
      </h2>
      {problems.length === 0 ? (
        <p className="mt-4 text-body text-muted-foreground">
          <Trans>No problems in the last 7 days.</Trans>
        </p>
      ) : (
        <ul aria-labelledby={heading} className="mt-2 divide-y divide-border">
          {problems.slice(0, shown).map((problem) => (
            <ProblemRow
              key={JSON.stringify([problem.from, problem.entry])}
              problem={problem}
              now={now}
            />
          ))}
        </ul>
      )}
      {problems.length > shown && (
        <Button variant="secondary" className="mt-4" onClick={() => setShown(shown + AT_A_TIME)}>
          <Trans>Show more problems</Trans>
        </Button>
      )}
    </section>
  );
}

/** The record holds only an ID, so the title comes from the library copy. */
function useTitle(item: DiagnosticsEntry["item"]) {
  const idOf = (kind: string) => (item?.kind === kind ? item.id : "");
  const track = useLibrary("music", (library) => library.track(idOf("track"))?.title);
  const book = useLibrary("books", (library) => library.book(idOf("book"))?.title);
  const episode = useLibrary("shows", (library) => library.episode(idOf("episode"))?.title);
  return track ?? book ?? episode;
}

function ProblemRow({ problem, now }: { readonly problem: RecentProblem; readonly now: number }) {
  const title = useTitle(problem.entry.item);
  return (
    <li className="py-3">
      <p className="text-body">{problemText(problem.entry, title)}</p>
      <p className="text-caption text-muted-foreground">{problemTime(problem, now)}</p>
    </li>
  );
}

function TechnicalEntries({ entries }: { readonly entries: ReadonlyArray<DiagnosticsEntry> }) {
  const { t } = useLingui();
  const list = useId();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(AT_A_TIME);
  const latest = open
    ? entries.toSorted((one, other) => other.until - one.until).slice(0, shown)
    : [];
  return (
    <section className="mt-section">
      <Button
        variant="secondary"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setOpen(!open)}
      >
        <Trans>Technical entries</Trans>
      </Button>
      <div id={list} hidden={!open}>
        {latest.length === 0 ? (
          <p className="mt-4 text-body text-muted-foreground">
            <Trans>There are no entries.</Trans>
          </p>
        ) : (
          <ul aria-label={t`Technical entries`} className="mt-2 divide-y divide-border">
            {latest.map((entry) => (
              <li
                key={JSON.stringify([entry.time, entry])}
                className="py-2 text-caption text-muted-foreground"
              >
                {describeEntry(entry)}
              </li>
            ))}
          </ul>
        )}
        {entries.length > shown && (
          <Button variant="secondary" className="mt-4" onClick={() => setShown(shown + AT_A_TIME)}>
            <Trans>Show more entries</Trans>
          </Button>
        )}
      </div>
    </section>
  );
}
