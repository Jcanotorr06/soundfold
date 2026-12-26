import {
  type CoverSource,
  type LitScreens,
  litScreens,
  type Theme,
  unlit,
} from "@soundfold/design";
import { useEffect, useState } from "react";
import { useUniwind } from "uniwind";

import { Backdrop } from "./backdrop.tsx";
import { useMoreContrast, useMotion } from "../device-settings.ts";
import { readPixels } from "./read-pixels.ts";
import { changeColors } from "./theme-colors.ts";

const litBy = litScreens(readPixels);

/** Keeps the last cover's light until the next one is ready, so that one melts into the other. */
function useLitScreens(cover: CoverSource | undefined): LitScreens {
  const { id, address } = cover ?? {};
  const [screens, setScreens] = useState(unlit);
  useEffect(() => {
    let current = true;
    const lit = id === undefined || address === undefined ? unlit : litBy({ id, address });
    void Promise.resolve(lit).then((next) => {
      if (current) setScreens(next);
    });
    return () => {
      current = false;
    };
  }, [id, address]);
  return screens;
}

const palettesOf = ({ light, dark }: LitScreens) => ({ light: light.colors, dark: dark.colors });

/**
 * Lights the whole app from a cover: the background behind the screen, and every theme color. Without a
 * cover, or with one whose colors can't be read, the app keeps the base palette. Show one at a time, as
 * the first thing in a screen.
 */
export function CoverLight({
  cover,
  drifting,
}: {
  readonly cover: CoverSource | undefined;
  /** Whether the background moves, as it does while something plays. */
  readonly drifting: boolean;
}) {
  const theme: Theme = useUniwind().theme === "dark" ? "dark" : "light";
  const screens = useLitScreens(cover);
  const motion = useMotion();
  const plain = useMoreContrast();
  useEffect(() => changeColors(palettesOf(screens), theme, motion), [screens, theme, motion]);
  useEffect(
    () => () => {
      changeColors(palettesOf(unlit), "light", false);
    },
    [],
  );
  if (plain) return null;
  const { backdrop } = screens[theme];
  // A plain background would look the same, but Android would still draw every frame.
  const moves = drifting && motion && backdrop !== undefined;
  return <Backdrop image={backdrop} theme={theme} drifting={moves} melting={motion} />;
}
