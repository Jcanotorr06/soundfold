import { basePalette } from "@soundfold/design";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, ScrollView, type ScrollViewInstance, StyleSheet, View } from "react-native";
import { ScopedVariables, useCSSVariable } from "uniwind";

import { useLight } from "../cover-light/cover-light.tsx";
import { MELT, useMeltingColors } from "../cover-light/melting.ts";
import { useMoreContrast, useMotion } from "../device-settings.ts";
import { useTheme } from "../settings/use-theme.ts";
import { useCoveredScroller } from "../shell/bar-heights.ts";
import { ScreenHeading } from "../shell/screen.tsx";
import { LibraryCover } from "./library-cover.tsx";
import { useCoverSource } from "./use-music-library.ts";

/**
 * The page of one item, such as an album. It fades from the color of its own cover, whatever is playing,
 * and its main button matches. With a grey cover, or one that can't be read, it is neutral.
 */
export function ItemScreen({
  name,
  coverId,
  intro,
  about,
  children,
}: {
  readonly name: string;
  readonly coverId: string | undefined;
  readonly intro?: string | undefined;
  /** A line or two about the item, and its main buttons. */
  readonly about: ReactNode;
  /** What is in it. */
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const { item } = useLight(useCoverSource(coverId));
  const button = useMeltingColors(item?.button ?? basePalette[theme], theme);
  // Read before the fade is there, because the device takes a moment to answer.
  const motion = useMotion();
  const plain = useMoreContrast();
  const { covered, ...scroller } = useCoveredScroller<ScrollViewInstance>();
  return (
    <View className="flex-1 bg-background">
      <ScrollView
        {...scroller}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: covered + 64 }}
      >
        <View className="px-gutter pt-safe-offset-16 pb-section">
          {item && !plain && <Fade from={item.fade} melts={motion} />}
          <View className="mb-8 w-72 max-w-full">
            <LibraryCover coverId={coverId} />
          </View>
          <ScreenHeading heading={name} intro={intro} />
          <ScopedVariables variables={button}>{about}</ScopedVariables>
        </View>
        <View className="px-gutter">{children}</View>
      </ScrollView>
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
