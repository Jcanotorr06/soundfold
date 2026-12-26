import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { Text } from "../components/text.tsx";
import { useMusicConnection } from "./use-music-connection.ts";

export function ConnectedSource() {
  const { t } = useLingui();
  const { state } = useMusicConnection();
  const source = state?.source;
  if (!source) return null;
  return (
    <View className="mt-section">
      <Text accessibilityRole="header" className="text-heading text-foreground">{t`Sources`}</Text>
      <Text className="mt-2 text-body text-foreground">{t`Navidrome · ${source.username}`}</Text>
      <Text className="text-body text-muted-foreground">{source.address}</Text>
    </View>
  );
}
