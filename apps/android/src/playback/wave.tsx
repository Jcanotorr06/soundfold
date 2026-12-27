import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, View } from "react-native";

import { LINE_HEIGHT, RIPPLE, waveTile } from "./wave-tiles.ts";

const RIPPLE_TIME = 3000;
const SETTLE = 700;

/** Moves by one ripple again and again, and holds still where it is when it stops. */
function useRipple(moving: boolean) {
  const [shift] = useState(() => new Animated.Value(0));
  // Worked out from the time, because Android can't say at once where it stopped.
  const stoppedAt = useRef(0);
  useEffect(() => {
    if (!moving) return undefined;
    const from = stoppedAt.current;
    const start = performance.now();
    const move = (share: number) =>
      Animated.timing(shift, {
        toValue: 1,
        duration: RIPPLE_TIME * share,
        easing: (time) => Easing.linear(time),
        useNativeDriver: true,
      });
    shift.setValue(from);
    move(1 - from).start(({ finished }) => {
      if (!finished) return;
      shift.setValue(0);
      Animated.loop(move(1)).start();
    });
    return () => {
      stoppedAt.current = (from + (performance.now() - start) / RIPPLE_TIME) % 1;
      shift.stopAnimation();
    };
  }, [moving, shift]);
  return shift;
}

/** 1 while the wave is lively, and 0 once it has settled. */
function useLiveliness(playing: boolean, motion: boolean) {
  const [liveliness] = useState(() => new Animated.Value(playing ? 1 : 0));
  useEffect(() => {
    const settling = Animated.timing(liveliness, {
      toValue: playing ? 1 : 0,
      duration: motion ? SETTLE : 0,
      useNativeDriver: true,
    });
    settling.start();
    return () => settling.stop();
  }, [playing, motion, liveliness]);
  return liveliness;
}

/** How the two parts of a line move, so that they move as one. */
export function useWave(playing: boolean, motion: boolean, visible: boolean) {
  return {
    shift: useRipple(playing && motion && visible),
    liveliness: useLiveliness(playing, motion),
  };
}

/** The shape of a Track, across this many dp. It ripples while playing and settles when paused. */
export function Wave({
  width,
  color,
  thickness,
  wave: { shift, liveliness },
}: {
  readonly width: number;
  readonly color: string;
  readonly thickness: 2 | 4;
  readonly wave: ReturnType<typeof useWave>;
}) {
  // One more, which waits before the start of the line.
  const ripples = Array.from({ length: Math.ceil(width / RIPPLE) + 1 }, (_, index) => index);
  const row = (shape: "lively" | "calm") => (
    <View className="absolute flex-row">
      {ripples.map((index) => (
        <Image
          key={index}
          source={{ uri: waveTile(shape, thickness) }}
          fadeDuration={0}
          style={{ width: RIPPLE, height: LINE_HEIGHT, tintColor: color }}
        />
      ))}
    </View>
  );
  const settled = liveliness.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <Animated.View
      style={{
        position: "absolute",
        start: -RIPPLE,
        transform: [
          { translateX: shift.interpolate({ inputRange: [0, 1], outputRange: [0, RIPPLE] }) },
        ],
      }}
    >
      <Animated.View style={{ opacity: liveliness }}>{row("lively")}</Animated.View>
      <Animated.View style={{ opacity: settled }}>{row("calm")}</Animated.View>
    </Animated.View>
  );
}
