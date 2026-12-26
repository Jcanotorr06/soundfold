import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Screen } from "./screen.tsx";

export function NotFoundScreen() {
  const { t } = useLingui();
  return (
    <Screen
      heading={t`There is no page here`}
      intro={t`The address may be mistyped, or the page may have moved.`}
    >
      <View className="mt-section">
        <ButtonLink href="/" text={t`Go to Home`} look="primary" />
      </View>
    </Screen>
  );
}
