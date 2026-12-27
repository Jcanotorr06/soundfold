import { useLingui } from "@lingui/react/macro";
import type { ShownNotice } from "@soundfold/core";
import { noticeWords } from "@soundfold/text";
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { useScreenReader } from "../device-settings.ts";
import { notices } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

const useNotice = () =>
  useSyncExternalStore(notices.state.subscribe, () => notices.state.getState().notice);

/** One notice at a time, just above the bottom bar. The core decides which. */
export function NoticeStrip() {
  const notice = useNotice();
  const run = useCommand();
  const screenReader = useScreenReader();
  useEffect(() => {
    void run(notices.hold("screen-reader", screenReader));
  }, [run, screenReader]);
  return notice && <NoticeCard key={notice.id} notice={notice} />;
}

function NoticeCard({ notice }: { readonly notice: ShownNotice }) {
  const { t } = useLingui();
  const run = useCommand();
  const { message, action } = noticeWords(notice);
  // React Native doesn't tell when a mouse is over something on Android.
  const hold = (on: boolean) => void run(notices.hold("focus", on));

  // TalkBack stays silent when a notice appears inside a live region, so this says it instead.
  const spoken = action === undefined ? message : t`${message}. ${action}`;
  useEffect(() => AccessibilityInfo.announceForAccessibility(spoken), [spoken]);

  // No event says that focus left a notice that has gone.
  useLayoutEffect(() => () => void run(notices.hold("focus", false)), [run]);

  return (
    <View
      className="mx-gutter mb-3 flex-row flex-wrap items-center rounded-3xl border border-border bg-card py-1 ps-5 pe-1"
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      <Text className="min-w-40 flex-1 py-2 text-body text-foreground">{message}</Text>
      <View className="ms-auto flex-row items-center">
        {action !== undefined && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action}
            className="min-h-12 min-w-12 items-center justify-center rounded-full px-4 active:bg-secondary"
            onPress={() => void run(notices.act(notice.id))}
          >
            <Text className="text-body text-link underline">{action}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Dismiss`}
          className="min-h-12 min-w-12 items-center justify-center rounded-full active:bg-secondary"
          onPress={() => void run(notices.dismiss(notice.id))}
        >
          <Icon name="x" />
        </Pressable>
      </View>
    </View>
  );
}
