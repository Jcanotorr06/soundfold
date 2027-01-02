import { useLingui } from "@lingui/react/macro";
import type { RecentQueue } from "@soundfold/core";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { Name, Text } from "../components/text.tsx";
import { useDownloadedIds } from "../downloads/use-downloads.ts";
import { LibraryCover } from "../library/library-cover.tsx";
import { useDownloadedOnly } from "../library/use-library.ts";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/** How wide a cover in the row is at the standard text size. */
const TILE = 128;

const nothing: ReadonlyArray<RecentQueue> = [];

export const useRecentQueues = () => useListening((state) => state.recentQueues) ?? nothing;

/**
 * The Recent Queues side by side, at the top of the Music library. Without any, there is no row. With the
 * **Downloaded** filter on, they are those that go on with a Downloaded Track.
 */
export function RecentQueuesRow() {
  const { t } = useLingui();
  const all = useRecentQueues();
  const downloaded = useDownloadedIds("track");
  const queues = useDownloadedOnly() ? all.filter(({ track }) => downloaded.has(track.id)) : all;
  const { fontScale, width } = useWindowDimensions();
  if (queues.length === 0) return null;
  return (
    <View className="mb-8">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {t`Recent Queues`}
      </Text>
      {/* It scrolls to the edges of the screen. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-gutter mt-4"
        contentContainerClassName="gap-4 px-gutter"
      >
        {queues.map((queue) => (
          <View key={queue.id} style={{ width: Math.min(TILE * fontScale, width * 0.6) }}>
            <ResumeButton queue={queue} className="active:opacity-80">
              <LibraryCover coverId={queue.track.coverId} />
              <View className="mt-3">
                <QueueText queue={queue} />
              </View>
            </ResumeButton>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

/** The Recent Queues below each other, in the Queue list. */
export function RecentQueuesList({ onResume }: { readonly onResume: () => void }) {
  return (
    <ScrollView nestedScrollEnabled className="flex-1">
      {useRecentQueues().map((queue) => (
        <ResumeButton
          key={queue.id}
          queue={queue}
          className="min-h-14 flex-row items-center gap-3 py-2 active:bg-secondary"
          onResume={onResume}
        >
          <View className="w-12">
            <LibraryCover coverId={queue.track.coverId} />
          </View>
          <View className="shrink grow">
            <QueueText queue={queue} />
          </View>
        </ResumeButton>
      ))}
    </ScrollView>
  );
}

function ResumeButton({
  queue,
  className,
  onResume,
  children,
}: {
  readonly queue: RecentQueue;
  readonly className: string;
  readonly onResume?: () => void;
  readonly children: ReactNode;
}) {
  const run = useCommand();
  const core = useCore();
  const place = usePlaceText(queue);
  const { title, artist } = queue.track;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, artist, place].filter(Boolean).join(", ")}
      className={className}
      onPress={() => {
        if (!core) return;
        onResume?.();
        void run(core.commands.player.resumeQueue(queue.id));
      }}
    >
      {children}
    </Pressable>
  );
}

/** Which Track of it is current. */
export function usePlaceText({ place, trackCount }: RecentQueue) {
  const { t } = useLingui();
  const position = place.index + 1;
  return t`Track ${position} of ${trackCount}`;
}

/** Where it goes on, because a Queue has no name. */
function QueueText({ queue }: { readonly queue: RecentQueue }) {
  const { title, artist } = queue.track;
  const place = usePlaceText(queue);
  return (
    <>
      <Name className="text-body text-foreground">{title}</Name>
      {artist !== "" && <Name className="text-caption text-muted-foreground">{artist}</Name>}
      <Text className="text-caption text-muted-foreground">{place}</Text>
    </>
  );
}
