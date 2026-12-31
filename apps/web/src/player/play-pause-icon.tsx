import { willPause } from "@soundfold/core";

import { Icon } from "#components/icon.tsx";

import { useListening } from "./use-player.ts";

/** What the main button does. It turns while Play waits to hear if another device has a newer Place. */
export function PlayPauseIcon() {
  const isChecking = useListening((state) => state.isChecking);
  const pauses = useListening(willPause);
  if (isChecking)
    return <Icon name="circleNotch" className="animate-spin motion-reduce:animate-none" />;
  return <Icon name={pauses ? "pauseFill" : "playFill"} />;
}
