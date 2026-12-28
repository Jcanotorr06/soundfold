import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Screen } from "../shell/screen.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** It may still arrive, until the library is whole. */
export function MissingScreen({
  heading,
  intro,
  isKnown = true,
}: {
  readonly heading: string;
  readonly intro: string;
  /** For what arrives beside the library: whether that is there. */
  readonly isKnown?: boolean;
}) {
  const { t } = useLingui();
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  if (!isWhole || !isKnown)
    return (
      <Screen heading={heading}>
        <LoadingLine />
      </Screen>
    );
  return (
    <Screen heading={heading} intro={intro}>
      <View className="mt-section">
        <ButtonLink href="/library" text={t`Go to Library`} look="primary" />
      </View>
    </Screen>
  );
}
