import { libraryStatusReason, type SourceKind } from "@soundfold/core";
import { sourceLibraryStatus } from "@soundfold/text";
import { View } from "react-native";
import { Text } from "../components/text.tsx";
import { useSource } from "./use-source.ts";

export function SourceLibraryStatus({
  kind,
  onHome,
}: {
  readonly kind: SourceKind;
  readonly onHome?: true;
}) {
  const { state: failure } = useSource(kind, (state) => libraryStatusReason(state, onHome));
  return (
    <View accessibilityLiveRegion="polite">
      {failure !== undefined && (
        <Text className="mt-4 text-body text-muted-foreground">
          {sourceLibraryStatus(kind, failure)}
        </Text>
      )}
    </View>
  );
}
