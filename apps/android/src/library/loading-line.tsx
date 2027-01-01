import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { type LibraryKind, useLibrary } from "./use-library.ts";

/** How much of a library has arrived, the first time that it loads. */
export function LoadingLine({ library = "music" }: { readonly library?: LibraryKind | undefined }) {
  const share = useLibrary(library, ({ state }) =>
    state.getState().status === "loading" ? state.getState().share : undefined,
  );
  return <LoadingShare share={share} />;
}

/** The same line for any share, or nothing while nothing loads. */
export function LoadingShare({ share }: { readonly share: number | undefined }) {
  const { t } = useLingui();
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
