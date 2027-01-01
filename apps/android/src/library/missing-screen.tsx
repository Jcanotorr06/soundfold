import { useLingui } from "@lingui/react/macro";
import { View } from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Screen } from "../shell/screen.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { type LibraryKind, useLibrary } from "./use-library.ts";

/** It may still arrive, until the library is whole. */
export function MissingScreen({
  heading,
  intro,
  library = "music",
  isKnown = true,
}: {
  readonly heading: string;
  readonly intro: string;
  readonly library?: LibraryKind;
  /** For what arrives beside the library: whether that is there. */
  readonly isKnown?: boolean;
}) {
  const { t } = useLingui();
  const isWhole = useLibrary(library, ({ state }) => state.getState().status === "whole");
  if (!isWhole || !isKnown)
    return (
      <Screen heading={heading}>
        <LoadingLine library={library} />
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
