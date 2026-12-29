import { Trans } from "@lingui/react/macro";
import { ContractViolation, pretendChecks } from "@soundfold/core";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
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
  "device player": checkAndroidPlayer,
  "device player with a Book": checkAndroidBook,
};
const entries = Object.entries(checks);
// The player waits twice until it gives up a lost connection.
const TIME_LIMIT = 60_000;
const describe = (name: string, error: unknown) =>
  `${name}, ${error instanceof ContractViolation ? error.check : String(error)},`;
const runChecks = Effect.forEach(entries, ([name, check]) =>
  // Also a mistake of our own, which would otherwise end all of them and never say so.
  Effect.map(Effect.exit(Effect.timeout(check, TIME_LIMIT)), (exit) => ({
    name: Exit.isFailure(exit) ? describe(name, Cause.squash(exit.cause)) : name,
    hasPassed: Exit.isSuccess(exit),
  })),
);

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

  const passed = results.filter(({ hasPassed }) => hasPassed).length;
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
      {results.map(
        ({ name, hasPassed }) =>
          !hasPassed && (
            <Text key={name} className="text-foreground">
              <Trans>{name} failed.</Trans>
            </Text>
          ),
      )}
    </ScrollView>
  );
}
