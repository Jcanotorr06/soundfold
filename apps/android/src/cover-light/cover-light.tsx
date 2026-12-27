import { type CoverSource, GLOW_REACH, lightReader, type Theme, unlit } from "@soundfold/design";
import { useIsFocused } from "expo-router";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Image, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { useMoreContrast, useMotion } from "../device-settings.ts";
import { useTheme } from "../settings/use-theme.ts";
import { Backdrop } from "./backdrop.tsx";
import { useMeltingColors } from "./melting.ts";
import { readPixels } from "./read-pixels.ts";

const lightOf = lightReader(readPixels);

/**
 * What a cover gives, in the theme that the app shows. Keeps the last cover's light until the next one
 * is ready, so that one melts into the other.
 */
export function useLight(cover: CoverSource | undefined) {
  const { id, address } = cover ?? {};
  const theme = useTheme();
  const [lights, setLights] = useState(unlit);
  useEffect(() => {
    let current = true;
    const lit = id === undefined || address === undefined ? unlit : lightOf({ id, address });
    void Promise.resolve(lit).then((next) => {
      if (current) setLights(next);
    });
    return () => {
      current = false;
    };
  }, [id, address]);
  return lights[theme];
}

interface Light {
  readonly colors: Record<string, string>;
  readonly backdrop: string | undefined;
  readonly glow: string | undefined;
  readonly theme: Theme;
}
const LightContext = createContext<Light | undefined>(undefined);

/**
 * Holds the light of a cover for each `Lit` inside it, so that one that opens later has it at once. Only
 * those are redrawn when it changes. Without a cover, or with one whose colors can't be read, they keep
 * the base palette.
 */
export function CoverLight({
  cover,
  children,
}: {
  readonly cover: CoverSource | undefined;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const { colors: palette, backdrop, glow } = useLight(cover);
  const light = { colors: useMeltingColors(palette, theme), backdrop, glow, theme };
  // oxlint-disable-next-line react/jsx-no-constructed-context-values -- The React Compiler keeps it.
  return <LightContext value={light}>{children}</LightContext>;
}

/** A part of the screen that is lit by the cover: its background, and every theme color inside it. */
export function Lit({
  drifting = false,
  className = "",
  children,
}: {
  /** Whether the background moves, as the open player's does while something plays. */
  readonly drifting?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const light = useContext(LightContext);
  const motion = useMotion();
  const plain = useMoreContrast();
  // Android would still draw every frame of a screen behind this one.
  const focused = useIsFocused();
  if (!light) throw new Error("Lit needs a CoverLight around it.");
  const { colors, backdrop, theme } = light;
  // A plain background would look the same, but Android would still draw every frame.
  const moves = focused && drifting && motion && backdrop !== undefined;
  return (
    <ScopedVariables variables={colors}>
      <View className={`bg-background ${className}`}>
        {!plain && <Backdrop image={backdrop} theme={theme} drifting={moves} melting={motion} />}
        {children}
      </View>
    </ScopedVariables>
  );
}

/**
 * The colors of the cover that lights this part of the screen, glowing outwards from it. Its parent is as
 * large as the cover. Keep text clear of it.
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
