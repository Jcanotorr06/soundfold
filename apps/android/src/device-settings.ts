import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

import { useSetting } from "./settings/use-setting.ts";

function useDeviceSetting(
  read: () => Promise<boolean>,
  event: "highTextContrastChanged" | "reduceMotionChanged" | "screenReaderChanged",
) {
  const [on, setOn] = useState<boolean>();
  useEffect(() => {
    void read().then(setOn);
    const listener = AccessibilityInfo.addEventListener(event, setOn);
    return () => listener.remove();
  }, [read, event]);
  return on;
}

const readMotion = () => AccessibilityInfo.isReduceMotionEnabled();
const readScreenReader = () => AccessibilityInfo.isScreenReaderEnabled();
const readContrast = () => AccessibilityInfo.isHighTextContrastEnabled();

/** Whether the device and the listener's settings allow motion. Until the device answers, nothing moves. */
export function useMotion() {
  const device = useDeviceSetting(readMotion, "reduceMotionChanged");
  const setting = useSetting((state) => state.reduceMotion);
  return device === false && setting === "device";
}

/**
 * Whether the device asks for high-contrast text. Android 14's separate contrast level can't be read
 * without native code of our own.
 */
export const useMoreContrast = () =>
  useDeviceSetting(readContrast, "highTextContrastChanged") === true;

export const useScreenReader = () =>
  useDeviceSetting(readScreenReader, "screenReaderChanged") === true;
