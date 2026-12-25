import { Trans, useLingui } from "@lingui/react/macro";
import type { PretendCore, RunningCore } from "@soundfold/core";
import * as Result from "effect/Result";
import { Redirect } from "expo-router";
import { Suspense, use, useState, useSyncExternalStore } from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { useCommand } from "../core-development/use-command.ts";
import { developmentCore } from "../start-up.ts";

export default function CoreDevelopmentRoute() {
  if (!developmentCore) return <Redirect href="/" />;
  return (
    <Suspense>
      <CoreDevelopment coreResult={developmentCore} />
    </Suspense>
  );
}

function CoreDevelopment({ coreResult }: { coreResult: NonNullable<typeof developmentCore> }) {
  const result = use(coreResult);
  return Result.isSuccess(result) ? (
    <CoreControls demo={result.success} />
  ) : (
    <Text accessibilityRole="alert">
      <Trans>The development core could not start.</Trans>
    </Text>
  );
}

function usePlayerState<A>(
  state: RunningCore["state"],
  select: (player: ReturnType<RunningCore["state"]["getState"]>["player"]) => A,
) {
  return useSyncExternalStore(state.subscribe, () => select(state.getState().player));
}

function CoreControls({ demo: { core, listLength } }: { demo: PretendCore }) {
  const { t } = useLingui();
  const title = usePlayerState(core.state, (player) => player.item?.title);
  const status = usePlayerState(core.state, (player) => player.status);
  const hasNext = usePlayerState(
    core.state,
    (player) => player.index >= 0 && player.index + 1 < listLength,
  );
  const run = useCommand();
  const [failed, setFailed] = useState(false);
  const { play, pause, skip } = core.commands.player;

  function send(command: typeof play) {
    void run(command).then((result) => setFailed(Result.isFailure(result)));
  }

  const actions = [
    { label: t`Play`, command: play, disabled: status === "playing" },
    { label: t`Pause`, command: pause, disabled: status !== "playing" },
    { label: t`Skip Track`, command: skip(1), disabled: !hasNext },
  ];

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 px-6 pt-safe-offset-16 pb-safe-offset-16"
    >
      <Text accessibilityRole="header" className="text-3xl text-foreground">
        <Trans>Core development</Trans>
      </Text>
      <Text className="text-xl text-foreground">{title}</Text>
      <Text className="text-lg text-muted-foreground">
        {status === "playing" ? <Trans>Playing</Trans> : <Trans>Paused</Trans>}
      </Text>
      {actions.map(({ label, command, disabled }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          className="min-h-12 justify-center rounded-lg bg-card px-4 py-2 disabled:opacity-50"
          disabled={disabled}
          onPress={() => send(command)}
        >
          <Text className="text-lg text-foreground">{label}</Text>
        </Pressable>
      ))}
      {failed && (
        <Text accessibilityRole="alert" className="text-foreground">
          <Trans>The playback command failed.</Trans>
        </Text>
      )}
    </ScrollView>
  );
}
