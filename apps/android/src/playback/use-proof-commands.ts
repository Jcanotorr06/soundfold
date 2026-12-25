import * as Effect from "effect/Effect";
import { useState } from "react";
import { proofCommands } from "./playback-proof.ts";

export function useProofCommands() {
  const [failed, setFailed] = useState(false);
  function run(command: typeof proofCommands.pause) {
    setFailed(false);
    void Effect.runPromise(Effect.catch(command, () => Effect.sync(() => setFailed(true))));
  }

  return {
    failed,
    playPlain: () => run(proofCommands.play("plain")),
    playWithGain: () => run(proofCommands.play("replayGain")),
    playBook: () => run(proofCommands.play("book")),
    seekIntoBook: () => run(proofCommands.seekIntoBook),
    pause: () => run(proofCommands.pause),
  };
}
