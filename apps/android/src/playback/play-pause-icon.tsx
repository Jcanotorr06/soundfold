import { willPause } from "@soundfold/core";
import { ActivityIndicator } from "react-native";
import { useCSSVariable } from "uniwind";

import { Icon } from "../components/icon.tsx";
import { useMotion } from "../device-settings.ts";
import { useListening } from "./use-player.ts";

const color = "--primary-foreground";

/** What the main button does. It turns while Play waits to hear if another device has a newer Place. */
export function PlayPauseIcon({ size = 24 }: { readonly size?: number }) {
  const isChecking = useListening((state) => state.isChecking);
  const pauses = useListening(willPause);
  const animated = useMotion();
  const fill = String(useCSSVariable(color));
  if (isChecking && animated) return <ActivityIndicator color={fill} />;
  const name = isChecking ? "circleNotch" : pauses ? "pauseFill" : "playFill";
  return <Icon name={name} color={color} size={size} />;
}
