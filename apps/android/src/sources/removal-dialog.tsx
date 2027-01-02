import { useLingui } from "@lingui/react/macro";
import type { sourceRemoval } from "@soundfold/text";
import { Pressable, View } from "react-native";

import { Dialog } from "../components/dialog.tsx";
import { Text } from "../components/text.tsx";

/** How far it got, for one that isn't over once the listener has agreed. */
export type Removal = "asking" | "removing" | "failed";

/** Asks before a Source's data is removed from this device. */
export function RemovalDialog({
  words,
  progress = "asking",
  confirm,
  close,
}: {
  readonly words: ReturnType<typeof sourceRemoval>;
  readonly progress?: Removal;
  readonly confirm: () => void;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  const pending = progress === "removing";
  return (
    <Dialog
      title={words.title}
      close={() => {
        if (!pending) close();
      }}
    >
      <Text className="mt-4 text-body text-foreground">{words.removes}</Text>
      {words.downloads !== undefined && (
        <Text className="mt-2 text-body text-foreground">{words.downloads}</Text>
      )}
      {words.unsent.map((line) => (
        <Text key={line} className="mt-2 text-body text-foreground">
          {line}
        </Text>
      ))}
      <View accessibilityLiveRegion="polite">
        {progress === "failed" && (
          <Text className="mt-2 text-body text-destructive">{words.error}</Text>
        )}
      </View>
      <View className="mt-6 flex-row flex-wrap justify-end gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Cancel`}
          accessibilityState={{ disabled: pending }}
          disabled={pending}
          onPress={close}
          className="min-h-12 justify-center rounded-full bg-secondary px-4 py-2 active:opacity-80 disabled:opacity-50"
        >
          <Text className="text-body text-foreground">{t`Cancel`}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.action}
          accessibilityState={{ disabled: pending }}
          disabled={pending}
          onPress={confirm}
          testID="confirm-removal"
          className="min-h-12 justify-center rounded-full px-4 py-2 active:bg-secondary disabled:opacity-50"
        >
          <Text className="text-body text-destructive">{words.action}</Text>
        </Pressable>
      </View>
    </Dialog>
  );
}
