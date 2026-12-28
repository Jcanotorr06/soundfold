import { basePalette } from "@soundfold/design";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { ScopedVariables, useCSSVariable } from "uniwind";

import { useLight } from "../cover-light/cover-light.tsx";
import { MELT, useMeltingColors } from "../cover-light/melting.ts";
import { useMoreContrast, useMotion } from "../device-settings.ts";
import { useTheme } from "../settings/use-theme.ts";
import { ScreenHeading } from "../shell/screen.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { type LibraryKind, useCoverSource } from "./use-library.ts";

export interface ItemHeaderProps {
  readonly name: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  /** Whether the cover isn't its own. */
  readonly colorless?: boolean;
  readonly intro?: string | undefined;
  /** A line or two about the item, and its main buttons. */
  readonly about: ReactNode;
}

/**
 * The top of the page of one item, such as an album. It fades from the color of its own cover, whatever
 * is playing, and its main button matches. With a grey cover, or one that can't be read, it is neutral.
 * So is the page of something that only borrows a cover.
 */
export function ItemHeader({
  name,
  coverId,
  library,
  colorless = false,
  intro,
  about,
}: ItemHeaderProps) {
  const theme = useTheme();
  const { item } = useLight(useCoverSource(colorless ? undefined : coverId, library));
  const button = useMeltingColors(item?.button ?? basePalette[theme], theme);
  // Read before the fade is there, because the device takes a moment to answer.
  const motion = useMotion();
  const plain = useMoreContrast();
  return (
    <View className="px-gutter pt-safe-offset-16 pb-section">
      {item && !plain && <Fade from={item.fade} melts={motion} />}
      <View className="mb-8 w-72 max-w-full">
        <LibraryCover coverId={coverId} library={library} />
      </View>
      <ScreenHeading heading={name} intro={intro} />
      <ScopedVariables variables={button}>{about}</ScopedVariables>
    </View>
  );
}

/** From a color into the background, behind the cover and the text above the list. */
function Fade({ from, melts }: { readonly from: string; readonly melts: boolean }) {
  const background = String(useCSSVariable("--background"));
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const melt = Animated.timing(opacity, {
      toValue: 1,
      duration: melts ? MELT : 0,
      useNativeDriver: true,
    });
    melt.start();
    return () => melt.stop();
  }, [melts, opacity]);
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity }]}>
      <View
        className="flex-1"
        style={{
          experimental_backgroundImage: [
            {
              type: "linear-gradient",
              colorStops: [{ color: from, positions: ["25%"] }, { color: background }],
            },
          ],
        }}
      />
    </Animated.View>
  );
}
