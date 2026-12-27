import {
  type CoverSource,
  GLOW_REACH,
  type ShownLights,
  lightReader,
  type Theme,
  unlit,
} from "@soundfold/design";
import { useIsFocused } from "expo-router";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Image } from "react-native";
import { useUniwind } from "uniwind";

import { Backdrop } from "./backdrop.tsx";
import { useMoreContrast, useMotion } from "../device-settings.ts";
import { readPixels } from "./read-pixels.ts";
import { changeColors } from "./theme-colors.ts";

const lightOf = lightReader(readPixels);

/** Keeps the last cover's light until the next one is ready, so that one melts into the other. */
function useLitScreens(cover: CoverSource | undefined): ShownLights {
  const { id, address } = cover ?? {};
  const [screens, setScreens] = useState(unlit);
  useEffect(() => {
    let current = true;
    const lit = id === undefined || address === undefined ? unlit : lightOf({ id, address });
    void Promise.resolve(lit).then((next) => {
      if (current) setScreens(next);
    });
    return () => {
      current = false;
    };
  }, [id, address]);
  return screens;
}

const palettesOf = ({ light, dark }: ShownLights) => ({ light: light.colors, dark: dark.colors });

interface Light {
  readonly backdrop: string | undefined;
  readonly glow: string | undefined;
  readonly theme: Theme;
  readonly drifting: boolean;
}
const LightContext = createContext<Light | undefined>(undefined);

/**
 * Lights every screen inside it from a cover: each `ScreenLight`, and the theme colors of the whole
 * app. Without a cover, or with one whose colors can't be read, the app keeps the base palette.
 */
export function CoverLight({
  cover,
  drifting,
  children,
}: {
  readonly cover: CoverSource | undefined;
  /** Whether the background moves, as it does while something plays. */
  readonly drifting: boolean;
  readonly children: ReactNode;
}) {
  const theme: Theme = useUniwind().theme === "dark" ? "dark" : "light";
  const screens = useLitScreens(cover);
  const motion = useMotion();
  useEffect(() => changeColors(palettesOf(screens), theme, motion), [screens, theme, motion]);
  useEffect(
    () => () => {
      changeColors(palettesOf(unlit), "light", false);
    },
    [],
  );
  const { backdrop, glow } = screens[theme];
  const light = { backdrop, glow, theme, drifting };
  // oxlint-disable-next-line react/jsx-no-constructed-context-values -- The React Compiler keeps it.
  return <LightContext value={light}>{children}</LightContext>;
}

/** The lit background of one screen. Put it first in the screen. */
export function ScreenLight() {
  const light = useContext(LightContext);
  const motion = useMotion();
  const plain = useMoreContrast();
  // Android would still draw every frame of those behind this one.
  const focused = useIsFocused();
  if (!light || plain) return null;
  const { backdrop, theme, drifting } = light;
  // A plain background would look the same, but Android would still draw every frame.
  const moves = focused && drifting && motion && backdrop !== undefined;
  return <Backdrop image={backdrop} theme={theme} drifting={moves} melting={motion} />;
}

/**
 * The colors of the cover that lights the app, glowing outwards from it. Its parent is as large as the
 * cover. Keep text clear of it.
 */
export function CoverGlow() {
  const light = useContext(LightContext);
  const plain = useMoreContrast();
  if (light?.glow === undefined || plain) return null;
  return (
    <Image
      source={{ uri: light.glow }}
      accessible={false}
      fadeDuration={0}
      resizeMode="stretch"
      className="absolute"
      style={{ inset: `${-100 * GLOW_REACH}%` }}
    />
  );
}
