import { useLingui } from "@lingui/react/macro";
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
import { useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Button } from "../components/button.tsx";
import { Text } from "../components/text.tsx";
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

export function DiagnosticsScreen() {
  const { t } = useLingui();
  const run = useCommand();
  const { entries } = useSyncExternalStore(diagnostics.state.subscribe, diagnostics.state.getState);
  const [said, setSaid] = useState<string>();
  const clear = async () => {
    const isCleared = Result.isSuccess(await run(diagnostics.clear));
    const words = isCleared ? t`Cleared` : t`The record couldn't be cleared.`;
    setSaid(words);
    // TalkBack stays silent when a live region appears together with its text.
    AccessibilityInfo.announceForAccessibility(words);
  };
  return (
    <SettingsFrame name={t`Diagnostics`}>
      <Text className="mt-4 text-title text-muted-foreground">
        {t`What went wrong in the last 7 days. It stays on this device.`}
      </Text>
      <View className="mt-section">
        <Heading text={t`Sources`} />
        <SourceNow kind="music" />
        <SourceNow kind="books-and-shows" />
      </View>
      <Problems entries={entries} />
      <TechnicalEntries entries={entries} />
      <View className="mt-section gap-4">
        <Heading text={t`Get help`} />
        <Text className="text-body text-muted-foreground">
          {t`Export the record first, and attach it to your report.`}
        </Text>
        <ExportDiagnostics />
        <ButtonLink href={reportAddress(thisApp)} text={t`Report a problem`} look="secondary" />
      </View>
      <View className="mt-section gap-3">
        <Button look="secondary" text={t`Clear`} onPress={() => void clear()} />
        {said !== undefined && <Text className="text-body text-muted-foreground">{said}</Text>}
      </View>
    </SettingsFrame>
  );
}

function Heading({ text }: { readonly text: string }) {
  return (
    <Text accessibilityRole="header" className="text-heading text-foreground">
      {text}
    </Text>
  );
}

function SourceNow({ kind }: { readonly kind: SourceKind }) {
  const { t } = useLingui();
  const { state } = useSource(kind);
  if (!state || !accountOf(state)) return null;
  const { message, last } = sourceSettingsStatus(kind, state);
  return (
    <View className="mt-4">
      <Text accessibilityRole="header" className="text-title text-foreground">
        {kind === "music" ? t`Navidrome` : t`Audiobookshelf`}
      </Text>
      <Text accessibilityLiveRegion="polite" className="text-body text-muted-foreground">
        {message}
      </Text>
      <Text className="text-body text-muted-foreground">{last}</Text>
    </View>
  );
}

function Problems({ entries }: { readonly entries: ReadonlyArray<DiagnosticsEntry> }) {
  const { t } = useLingui();
  const now = useNow();
  const [shown, setShown] = useState(AT_A_TIME);
  const problems = recentProblems(entries, (entry) => problemText(entry));
  return (
    <View className="mt-section">
      <Heading text={t`Recent problems`} />
      {problems.length === 0 && (
        <Text className="mt-4 text-body text-muted-foreground">
          {t`No problems in the last 7 days.`}
        </Text>
      )}
      {problems.slice(0, shown).map((problem) => (
        <ProblemRow
          key={JSON.stringify([problem.from, problem.entry])}
          problem={problem}
          now={now}
        />
      ))}
      {problems.length > shown && (
        <View className="mt-4">
          <Button
            look="secondary"
            text={t`Show more problems`}
            onPress={() => setShown(shown + AT_A_TIME)}
          />
        </View>
      )}
    </View>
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
    // TalkBack reads what happened and when together.
    <View accessible className="border-b border-border py-3">
      <Text className="text-body text-foreground">{problemText(problem.entry, title)}</Text>
      <Text className="text-caption text-muted-foreground">{problemTime(problem, now)}</Text>
    </View>
  );
}

function TechnicalEntries({ entries }: { readonly entries: ReadonlyArray<DiagnosticsEntry> }) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(AT_A_TIME);
  const latest = open
    ? [...entries].sort((one, other) => other.until - one.until).slice(0, shown)
    : [];
  return (
    <View className="mt-section">
      <Button
        look="secondary"
        text={t`Technical entries`}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open && latest.length === 0 && (
        <Text className="mt-4 text-body text-muted-foreground">{t`There are no entries.`}</Text>
      )}
      {latest.map((entry) => (
        <Text
          selectable
          key={JSON.stringify([entry.time, entry])}
          className="border-b border-border py-2 text-caption text-muted-foreground"
        >
          {describeEntry(entry)}
        </Text>
      ))}
      {open && entries.length > shown && (
        <View className="mt-4">
          <Button
            look="secondary"
            text={t`Show more entries`}
            onPress={() => setShown(shown + AT_A_TIME)}
          />
        </View>
      )}
    </View>
  );
}
