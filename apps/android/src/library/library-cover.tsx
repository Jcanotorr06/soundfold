import { View } from "react-native";

import { Cover } from "../cover-light/cover.tsx";
import { useCover } from "./use-music-library.ts";

/** A cover from the library, in a square as wide as its column. The title beside it says what it is. */
export function LibraryCover({ coverId }: { readonly coverId: string | undefined }) {
  const address = useCover(coverId);
  return (
    <View className="aspect-square w-full items-start justify-end">
      {address === undefined ? (
        <View className="size-full rounded-xs bg-secondary" />
      ) : (
        <Cover source={address} name="" className="h-full" wideClassName="w-full" />
      )}
    </View>
  );
}
