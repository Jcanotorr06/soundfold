import { useLingui } from "@lingui/react/macro";
import type { SourceDetails, SourceKind } from "@soundfold/core";
import { sourceName } from "@soundfold/text";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { Wordmark } from "../components/wordmark.tsx";
import { Screen } from "../shell/screen.tsx";
import { SourceTile } from "./source-tile.tsx";

const sourceKinds: ReadonlyArray<SourceKind> = ["music", "books-and-shows"];

/** What someone without a connected Source sees first. */
export function WelcomeScreen({
  remembered,
  choose,
}: {
  /** The accounts to sign in to again. */
  readonly remembered: Readonly<Record<SourceKind, SourceDetails | undefined>>;
  readonly choose: (kind: SourceKind) => void;
}) {
  const { t } = useLingui();
  const { width, fontScale } = useWindowDimensions();
  const isBack = sourceKinds.some((kind) => remembered[kind]);
  return (
    <Screen>
      <Wordmark />
      <Text
        accessibilityRole="header"
        // At large text, it stops growing before its longest word would break.
        maxFontSizeMultiplier={Math.max(1, (width * 0.18) / 48)}
        className="mt-16 text-display text-foreground"
      >
        {isBack ? t`Welcome back.` : t`All your audio, together.`}
      </Text>
      <Text className="mt-3 text-title text-muted-foreground">
        {isBack ? t`Sign in again to keep listening.` : t`Connect a server to start listening.`}
      </Text>
      <View className="mt-section gap-3">
        {sourceKinds.map((kind) => {
          const name = sourceName(kind);
          const detail =
            remembered[kind]?.username ?? (kind === "music" ? t`Music` : t`Audiobooks & podcasts`);
          return (
            <Pressable
              key={kind}
              testID={`source-${kind}`}
              accessibilityRole="button"
              accessibilityLabel={t`${name}, ${detail}`}
              onPress={() => choose(kind)}
              className="flex-row items-center gap-4 rounded-2xl border border-border bg-card p-4 active:bg-secondary"
            >
              {/* At large text, the words need its room. */}
              {fontScale < 1.5 && <SourceTile kind={kind} />}
              <View className="shrink grow">
                <Text className="text-body text-foreground">{name}</Text>
                <Text className="text-caption text-muted-foreground">{detail}</Text>
              </View>
              <Icon name="caretRight" color="--muted-foreground" size={20} />
            </Pressable>
          );
        })}
      </View>
      <Text className="mt-5 text-center text-caption text-muted-foreground">
        {isBack ? t`You can sign in to the other one later.` : t`You can add another source later.`}
      </Text>
    </Screen>
  );
}
