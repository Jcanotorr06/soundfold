import type { NativeIntent } from "expo-router";

import { isPlayerLink } from "../playback/player-link.ts";

/**
 * Turns an address from outside the app into one of its pages. When the player is what the app starts with,
 * it first opens Home, and the root layout then opens the player over it.
 */
export const redirectSystemPath: NonNullable<NativeIntent["redirectSystemPath"]> = ({
  path,
  initial,
}) => {
  if (!isPlayerLink(path)) return path;
  return initial ? "/" : "/player";
};
