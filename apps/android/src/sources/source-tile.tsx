import type { SourceKind } from "@soundfold/core";
import { mediumIcons } from "@soundfold/design";
import { View } from "react-native";

import { Icon } from "../components/icon.tsx";

/** Stands for a server, in place of its own logo. */
export function SourceTile({ kind }: { readonly kind: SourceKind }) {
  return (
    <View className="size-12 shrink-0 items-center justify-center rounded-xl bg-secondary">
      <Icon name={mediumIcons[kind === "music" ? "music" : "audiobook"].icon} />
    </View>
  );
}
