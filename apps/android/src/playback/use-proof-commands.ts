import * as Result from "effect/Result";
import { useState } from "react";
import { useCommand } from "../core-development/use-command.ts";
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
    playPlain: () => run(proofCommands.play("plain")),
    playWithGain: () => run(proofCommands.play("replayGain")),
    playBook: () => run(proofCommands.play("book")),
    playNetwork: () => run(proofCommands.play("network")),
    playGapless: (format: Parameters<typeof proofCommands.playGapless>[0]) =>
      run(proofCommands.playGapless(format)),
    retry: () => run(proofCommands.retry),
    seekIntoBook: () => run(proofCommands.seekIntoBook),
    pause: () => run(proofCommands.pause),
  };
}
