import { useLingui } from "@lingui/react/macro";
import { placeToRecover, type SpokenItem } from "@soundfold/core";
import { placesText, spokenPlaces } from "@soundfold/text";
import { Pressable, View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

export const usePlaceToRecover = (item: SpokenItem) =>
  useListening((state) => placeToRecover(state, item));

/**
 * Offers the Place on this device while the server has another one and nobody can tell which was heard last.
 * docs/failures-and-diagnostics.md#progress-cant-be-verified
 */
export function ResumeFromDevice({ item }: { readonly item: SpokenItem }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const places = usePlaceToRecover(item);
  if (!places) return null;
  return (
    <View className="mt-4 items-start gap-2">
      <Text
        accessibilityLabel={spokenPlaces(places)}
        className="text-body text-muted-foreground tabular-nums"
      >
        {placesText(places)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Resume from this device`}
        className="min-h-12 justify-center rounded-full bg-secondary px-6 py-2 active:opacity-80"
        onPress={() => {
          if (core) void run(core.commands.player.resumeFromDevice(item));
        }}
      >
        <Text className="text-lg text-foreground">{t`Resume from this device`}</Text>
      </Pressable>
    </View>
  );
}
