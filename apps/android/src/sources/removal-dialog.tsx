import { useLingui } from "@lingui/react/macro";
import type { sourceRemoval } from "@soundfold/text";
import { Pressable, View } from "react-native";

import { Dialog } from "../components/dialog.tsx";
import { Text } from "../components/text.tsx";

/** Asks before a Source's data is removed from this device. */
export function RemovalDialog({
  words,
  pending = false,
  failed = false,
  confirm,
  close,
}: {
  readonly words: ReturnType<typeof sourceRemoval>;
  readonly pending?: boolean;
  readonly failed?: boolean;
  readonly confirm: () => void;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  return (
    <Dialog
      title={words.title}
      close={() => {
        if (!pending) close();
      }}
    >
      <Text className="mt-4 text-body text-foreground">{words.removes}</Text>
      {words.unsent.map((line) => (
        <Text key={line} className="mt-2 font-bold text-body text-foreground">
          {line}
        </Text>
      ))}
      <View accessibilityLiveRegion="polite">
        {failed && <Text className="mt-2 text-body text-destructive">{words.error}</Text>}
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
