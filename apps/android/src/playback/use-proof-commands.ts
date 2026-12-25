import * as Effect from "effect/Effect";
import { useState } from "react";
import { type PlaybackProofUnavailable, proofCommands } from "./playback-proof.ts";

export function useProofCommands() {
  const [failure, setFailure] = useState<PlaybackProofUnavailable>();
  function run(command: typeof proofCommands.pause) {
    setFailure(undefined);
    void Effect.runPromise(Effect.catch(command, (error) => Effect.sync(() => setFailure(error))));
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
