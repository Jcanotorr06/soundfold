import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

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

/** Whether the device allows motion. Until it answers, nothing moves. */
export const useMotion = () => useDeviceSetting(readMotion, "reduceMotionChanged") === false;

/**
 * Whether the device asks for high-contrast text. Android 14's separate contrast level can't be read
 * without native code of our own.
 */
export const useMoreContrast = () =>
  useDeviceSetting(readContrast, "highTextContrastChanged") === true;

export const useScreenReader = () =>
  useDeviceSetting(readScreenReader, "screenReaderChanged") === true;
