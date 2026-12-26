import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { useMusicLibrary } from "./use-music-library.ts";

/** How much of the library has arrived, the first time that it loads. */
export function LoadingLine() {
  const { t } = useLingui();
  const share = useMusicLibrary(({ state }) =>
    state.getState().status === "loading" ? state.getState().share : undefined,
  );
  return (
    // Always as high, so that nothing moves when it goes.
    <View className="h-1">
      {share !== undefined && (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t`Loading your library`}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
          className="h-1 overflow-hidden rounded-full bg-secondary"
        >
          <View className="h-1 bg-primary" style={{ width: `${share * 100}%` }} />
        </View>
      )}
    </View>
  );
}
