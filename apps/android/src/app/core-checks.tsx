import { Trans } from "@lingui/react/macro";
import { pretendChecks } from "@soundfold/core";
import * as Result from "effect/Result";
import * as Effect from "effect/Effect";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { deviceChecks } from "../storage/device-checks.ts";
import { useCommand } from "../use-command.ts";

export default function CoreChecksRoute() {
  if (!__DEV__ && process.env.EXPO_PUBLIC_CORE_CHECKS !== "1") return <Redirect href="/" />;
  return <CoreChecks />;
}

const checks: typeof pretendChecks = { ...pretendChecks, ...deviceChecks };
const entries = Object.entries(checks);
const runChecks = Effect.forEach(entries, ([name, check]) =>
  Effect.map(Effect.result(Effect.timeout(check, 15_000)), (result) => ({ name, result })),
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

  const passed = results.filter(({ result }) => Result.isSuccess(result)).length;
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
        ({ name, result }) =>
          Result.isFailure(result) && (
            <Text key={name} className="text-foreground">
              <Trans>{name} failed.</Trans>
            </Text>
          ),
      )}
    </ScrollView>
  );
}
