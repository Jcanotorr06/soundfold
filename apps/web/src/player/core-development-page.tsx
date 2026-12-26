import { Trans, useLingui } from "@lingui/react/macro";
import type { PretendCore, RunningCore } from "@soundfold/core";
import * as Result from "effect/Result";
import { Suspense, use, useState, useSyncExternalStore } from "react";
import { Button } from "#components/ui/button.tsx";
import { Page } from "../shell/page.tsx";
import { developmentCore } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

export function CoreDevelopmentPage() {
  if (!developmentCore) return null;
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
    <p role="alert">
      <Trans>The development core could not start.</Trans>
    </p>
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

  return (
    <Page name={t`Core development`}>
      <p className="text-xl">{title}</p>
      <p>{status === "playing" ? <Trans>Playing</Trans> : <Trans>Paused</Trans>}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => send(play)} disabled={status === "playing"}>
          <Trans>Play</Trans>
        </Button>
        <Button onClick={() => send(pause)} disabled={status !== "playing"}>
          <Trans>Pause</Trans>
        </Button>
        <Button onClick={() => send(skip(1))} disabled={!hasNext}>
          <Trans>Skip Track</Trans>
        </Button>
      </div>
      {failed && (
        <p role="alert">
          <Trans>The playback command failed.</Trans>
        </p>
      )}
    </Page>
  );
}
