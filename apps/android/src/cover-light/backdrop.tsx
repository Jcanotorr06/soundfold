import type { Theme } from "@soundfold/design";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from "react-native";

import { MELT } from "./melting.ts";

// Both animations run on Android's own thread, so they stay smooth while TypeScript is busy. Uniwind
// doesn't read className on Animated views.

const DRIFT = 26_000;
const EASE = Easing.inOut((time) => Easing.sin(time));

/** Goes from 0 to 1 and back while the background drifts, and holds still where it is when it stops. */
function useDrift(drifting: boolean) {
  const [drift] = useState(() => new Animated.Value(0));
  // Worked out from the time, because Android can't say at once where it stopped.
  const stoppedAt = useRef(0);
  useEffect(() => {
    if (!drifting) return;
    let where = () => stoppedAt.current;
    const glide = (from: number, to: number) => {
      const start = performance.now();
      const duration = DRIFT * Math.abs(to - from);
      where = () => from + (to - from) * EASE(Math.min(1, (performance.now() - start) / duration));
      Animated.timing(drift, {
        toValue: to,
        duration,
        easing: EASE,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) glide(to, 1 - to);
      });
    };
    glide(stoppedAt.current, stoppedAt.current < 0.5 ? 1 : 0);
    return () => {
      stoppedAt.current = where();
      drift.stopAnimation();
    };
  }, [drifting, drift]);
  return drift;
}

interface Layer {
  readonly key: number;
  readonly image: string | undefined;
  readonly theme: Theme;
  readonly melts: boolean;
}

/** The background. Each new image fades in over the last one, which then goes. */
export function Backdrop({
  image,
  theme,
  drifting,
  melting,
}: {
  readonly image: string | undefined;
  readonly theme: Theme;
  readonly drifting: boolean;
  /** Whether a new image fades in, or appears at once. */
  readonly melting: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const drift = useDrift(drifting);
  const [layers, setLayers] = useState<ReadonlyArray<Layer>>([
    { key: 0, image, theme, melts: melting },
  ]);
  const top = layers.at(-1);
  if (top && (top.image !== image || top.theme !== theme)) {
    // Text changes at once when the device goes from light to dark, so the background must too.
    const melts = melting && top.theme === theme;
    setLayers([...layers, { key: top.key + 1, image, theme, melts }]);
  }

  const between = <Value extends number | string>(from: Value, to: Value) =>
    drift.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="absolute inset-0 overflow-hidden"
    >
      <Animated.View
        style={{
          position: "absolute",
          // Larger than what it lights, so that its edges stay out of sight while it drifts.
          inset: "-15%",
          transform: [
            { scale: between(1, 1.18) },
            // The browser's 5% and -4% of a layer that is 130% of the screen.
            { translateX: between(0, width * 0.065) },
            { translateY: between(0, height * -0.052) },
            { rotate: between("0deg", "5deg") },
          ],
        }}
      >
        {layers.map(({ key, image: source, melts }) => (
          <BackdropLayer
            key={key}
            image={source}
            melts={melts}
            onShown={() => setLayers((all) => all.filter((layer) => layer.key >= key))}
          />
        ))}
      </Animated.View>
    </View>
  );
}

function BackdropLayer({
  image,
  melts,
  onShown,
}: {
  readonly image: string | undefined;
  readonly melts: boolean;
  readonly onShown: () => void;
}) {
  const [opacity] = useState(() => new Animated.Value(0));
  const appear = () =>
    Animated.timing(opacity, {
      toValue: 1,
      duration: melts ? MELT : 0,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onShown();
    });
  if (image === undefined) {
    return (
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} onLayout={appear}>
        <View className="flex-1 bg-background" />
      </Animated.View>
    );
  }
  return (
    <Animated.Image
      source={{ uri: image }}
      fadeDuration={0}
      resizeMode="stretch"
      style={[StyleSheet.absoluteFill, { opacity }]}
      onLoad={appear}
    />
  );
}
