import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { ContractViolation, pretendChecks } from "@soundfold/core";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { checkAndroidDownloader } from "../downloads/downloader-checks.ts";
import { checkAndroidBook, checkAndroidPlayer } from "../playback/player-checks.ts";
import { deviceChecks } from "../storage/device-checks.ts";
import { useCommand } from "../use-command.ts";

export default function CoreChecksRoute() {
  if (!__DEV__ && process.env.EXPO_PUBLIC_CORE_CHECKS !== "1") return <Redirect href="/" />;
  return <CoreChecks />;
}

const checks: typeof pretendChecks = {
  ...pretendChecks,
  ...deviceChecks,
  "device downloader": checkAndroidDownloader,
  "device player": checkAndroidPlayer,
  "device player with a Book": checkAndroidBook,
};
const entries = Object.entries(checks);
// The player waits twice until it gives up a lost connection.
const TIME_LIMIT_SECONDS = 60;

function describeFailure(cause: Cause.Cause<unknown>): string {
  const reasons = cause.reasons.filter((reason) => !Cause.isInterruptReason(reason));
  return reasons.length === 0
    ? String(Cause.squash(cause))
    : reasons.map((reason) => describeReason(Cause.fromReasons([reason]))).join("\n");
}

function describeReason(cause: Cause.Cause<unknown>): string {
  const error = Cause.squash(cause);
  if (error instanceof ContractViolation) {
    const step = error.check;
    return error.timedOut ? t`Timed out during ${step}.` : t`Assertion ${step} failed.`;
  }
  if (Cause.isTimeoutError(error)) return t`Timed out after ${TIME_LIMIT_SECONDS} seconds.`;
  const [failure] = Cause.prettyErrors(cause);
  if (failure && "reason" in failure && typeof failure.reason === "string") {
    return `${String(failure)} (${failure.reason})`;
  }
  return String(failure ?? error);
}

const runChecks = Effect.suspend(() => {
  let lastPassed: string | undefined;
  return Effect.forEach(entries, ([name, check]) =>
    // Keep going after a failed check, including a defect or a timeout.
    Effect.map(Effect.exit(Effect.timeout(check, TIME_LIMIT_SECONDS * 1000)), (exit) => {
      if (Exit.isSuccess(exit)) {
        lastPassed = name;
        return { name, failure: undefined };
      }
      return { name, failure: { lastPassed, reason: describeFailure(exit.cause) } };
    }),
  );
});

function CoreChecks() {
  const run = useCommand();
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Effect.Success<typeof runChecks>>([]);

  function start() {
    setRunning(true);
    setResults([]);
    void run(runChecks).then((result) => {
      if (Result.isSuccess(result)) setResults(result.success);
      setRunning(false);
    });
  }

  const passed = results.filter(({ failure }) => failure === undefined).length;
  const total = entries.length;
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 px-6 pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-3xl text-foreground">
        <Trans>Core interface checks</Trans>
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: running }}
        className="min-h-12 justify-center rounded-lg bg-card px-4 py-2"
        disabled={running}
        onPress={start}
      >
        <Text className="text-lg text-foreground">
          <Trans>Run interface checks</Trans>
        </Text>
      </Pressable>
      {running && (
        <Text className="text-foreground">
          <Trans>Running interface checks…</Trans>
        </Text>
      )}
      {results.length > 0 && (
        <Text accessibilityRole="alert" className="text-foreground">
          <Trans>
            {passed} of {total} interface checks passed.
          </Trans>
        </Text>
      )}
      {results.map(({ name, failure }) => {
        if (!failure) return null;
        const { reason, lastPassed } = failure;
        return (
          <Text key={name} className="text-foreground">
            <Trans>
              {name} failed. {reason}
            </Trans>
            {"\n"}
            {lastPassed === undefined ? (
              <Trans>No interface check passed before this.</Trans>
            ) : (
              <Trans>Last passed: {lastPassed}</Trans>
            )}
          </Text>
        );
      })}
    </ScrollView>
  );
}
