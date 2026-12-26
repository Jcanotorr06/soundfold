import * as Result from "effect/Result";
import { useState } from "react";
import { useCommand } from "../use-command.ts";
import { type PlaybackProofUnavailable, proofCommands } from "./playback-proof.ts";

export function useProofCommands() {
  const [failure, setFailure] = useState<PlaybackProofUnavailable>();
  const runCommand = useCommand();
  function run(command: typeof proofCommands.pause) {
    setFailure(undefined);
    void runCommand(command).then((result) => {
      if (Result.isFailure(result)) setFailure(result.failure);
    });
  }

  return {
    failed: failure !== undefined,
    play: () => run(proofCommands.play),
    seek: () => run(proofCommands.seek),
    pause: () => run(proofCommands.pause),
  };
}
