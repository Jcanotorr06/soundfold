import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { rowKeys, type Track } from "@soundfold/core";
import { clockText, spokenClock } from "@soundfold/text";
import * as Result from "effect/Result";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  Pressable,
  useWindowDimensions,
  View,
} from "react-native";

import { Icon } from "../components/icon.tsx";
import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Name, Text } from "../components/text.tsx";
import { DownloadMark } from "../downloads/download-mark.tsx";
import { useDownloadWords } from "../downloads/use-downloads.ts";
import { useGoToAlbum } from "../library/use-go-to.ts";
import { useCommand } from "../use-command.ts";
import { RecentQueuesList, useRecentQueues } from "./recent-queues.tsx";
import { useCore, useListening } from "./use-player.ts";
import { useRowDrag } from "./use-row-drag.ts";

/** Two lines of text. */
const ROW = 64;

const nothing: ReadonlyArray<Track> = [];

/** The Queue, with shuffle and repeat, or the Recent Queues. It fills the height that it gets, and scrolls inside it. */
export function QueueList() {
  const { t } = useLingui();
  const tracks = useListening(({ queue }) => queue) ?? nothing;
  const keys = rowKeys(tracks);
  const recentCount = useRecentQueues().length;
  const [isRecentShown, showRecent] = useState(false);
  // So that it doesn't open by itself once there are some again.
  if (isRecentShown && recentCount === 0) showRecent(false);
  return (
    <View className="flex-1">
      <View className="-me-3 flex-row flex-wrap items-center gap-1">
        <View className="shrink grow py-2">
          <Text accessibilityRole="header" className="text-title text-foreground">
            {isRecentShown ? t`Recent Queues` : t`Queue`}
          </Text>
          <Text className="text-caption text-muted-foreground">
            {isRecentShown
              ? plural(recentCount, { one: "# Queue", other: "# Queues" })
              : plural(tracks.length, { one: "# Track", other: "# Tracks" })}
          </Text>
        </View>
        {!isRecentShown && <Modes />}
        {recentCount > 0 && (
          <ToggleButton
            name={t`Recent Queues`}
            on={isRecentShown}
            onPress={() => showRecent(!isRecentShown)}
          >
            <Icon
              name="clockCounterClockwise"
              color={isRecentShown ? "--primary" : "--foreground"}
            />
          </ToggleButton>
        )}
      </View>
      {isRecentShown ? (
        <RecentQueuesList onResume={() => showRecent(false)} />
      ) : (
        <Rows tracks={tracks} keys={keys} />
      )}
    </View>
  );
}

const repeatIcons = { off: "repeat", queue: "repeat", track: "repeatOnce" } as const;

function Modes() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const shuffled = useListening((state) => state.shuffled) ?? false;
  const repeat = useListening((state) => state.repeat) ?? "off";
  if (!core) return null;
  const { toggleShuffle, stepRepeat } = core.commands.player;
  const repeatNames = {
    off: t`Repeat`,
    queue: t`Repeat the Queue`,
    track: t`Repeat this Track`,
  };
  return (
    <>
      <ToggleButton name={t`Shuffle`} on={shuffled} onPress={() => void run(toggleShuffle)}>
        <Icon name="shuffle" color={shuffled ? "--primary" : "--foreground"} />
      </ToggleButton>
      <ToggleButton
        name={repeatNames[repeat]}
        on={repeat !== "off"}
        onPress={() => void run(stepRepeat)}
      >
        <Icon name={repeatIcons[repeat]} color={repeat === "off" ? "--foreground" : "--primary"} />
      </ToggleButton>
    </>
  );
}

function ToggleButton({
  name,
  on,
  onPress,
  children,
}: {
  readonly name: string;
  readonly on: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: on }}
      className={`size-12 items-center justify-center rounded-full active:bg-secondary ${on ? "bg-secondary" : ""}`}
      onPress={onPress}
    >
      {children}
    </Pressable>
  );
}

function Rows({
  tracks,
  keys,
}: {
  readonly tracks: ReadonlyArray<Track>;
  readonly keys: ReadonlyArray<string>;
}) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const goToAlbum = useGoToAlbum("player");
  const { fontScale } = useWindowDimensions();
  const current = useListening(({ player }) => player.index) ?? 0;
  const list = useRef<LegendListRef>(null);
  const box = useRef<HostInstance>(null);

  async function move(from: number, to: number | "next") {
    if (!core) return;
    const moved = await run(core.commands.player.move(from, to));
    if (Result.isFailure(moved) || moved.success === undefined) return;
    AccessibilityInfo.announceForAccessibility(
      t`Moved to ${moved.success + 1} of ${tracks.length}`,
    );
  }
  async function remove(index: number) {
    if (!core) return;
    const removed = await run(core.commands.player.remove(index));
    if (Result.isSuccess(removed))
      AccessibilityInfo.announceForAccessibility(t`Removed from the Queue`);
  }
  const { drag, handleProps } = useRowDrag(
    list,
    box,
    tracks.length,
    (from, to) => void move(from, to),
  );

  // Stays with the current Track, unless the listener has scrolled away from it.
  const last = useRef(current);
  useEffect(() => {
    const state = list.current?.getState();
    const before = last.current;
    last.current = current;
    if (!state || before === current || before < state.start || before > state.end) return;
    void list.current?.scrollIndexIntoView({ index: current, animated: false });
  }, [current]);

  if (!core) return null;
  const { player } = core.commands;
  const itemsFor = (index: number, albumId: string): ReadonlyArray<MenuItem> => [
    ...(index === current ? [] : [{ name: t`Play next`, onPress: () => void move(index, "next") }]),
    ...(index === 0 ? [] : [{ name: t`Move up`, onPress: () => void move(index, index - 1) }]),
    ...(index === tracks.length - 1
      ? []
      : [{ name: t`Move down`, onPress: () => void move(index, index + 1) }]),
    {
      name: t`Remove`,
      onPress: () => void remove(index),
    },
    goToAlbum(albumId),
  ];
  return (
    // Wider than the rows, because it would cut off the ends of their buttons.
    <View ref={box} className="-mx-3 flex-1">
      <LegendList
        ref={list}
        nestedScrollEnabled
        data={tracks}
        // What a row shows besides its Track.
        extraData={[current, drag, tracks]}
        keyExtractor={(_, index) => keys[index] ?? String(index)}
        estimatedItemSize={ROW * fontScale}
        initialScrollIndex={current}
        alwaysRender={{ indices: drag ? [drag.from] : [] }}
        renderItem={({ item, index }) => (
          <View className={`px-3 ${drag?.from === index ? "opacity-50" : ""}`}>
            <WithMenu
              name={item.title}
              className="flex-row items-center"
              items={() => itemsFor(index, item.albumId)}
            >
              {(openMenu) => (
                <>
                  {/* Moving without dragging is in the menu. */}
                  <View
                    importantForAccessibility="no-hide-descendants"
                    testID={`handle-${index + 1}`}
                    className="-ms-3 min-h-14 w-12 items-center justify-center self-stretch"
                    {...handleProps(index)}
                  >
                    <Icon name="dotsSixVertical" color="--muted-foreground" />
                  </View>
                  <QueuedTrack
                    track={item}
                    isCurrent={index === current}
                    onPress={() => void run(player.playAt(index))}
                    onLongPress={openMenu}
                  />
                </>
              )}
            </WithMenu>
            {(drag?.gap === index ||
              (drag?.gap === tracks.length && index === tracks.length - 1)) && (
              <View
                pointerEvents="none"
                className={`absolute inset-x-0 h-0.5 bg-primary ${drag.gap === index ? "top-0" : "bottom-0"}`}
              />
            )}
          </View>
        )}
      />
    </View>
  );
}

function QueuedTrack({
  track: { id, title, artist, durationSeconds },
  isCurrent,
  onPress,
  onLongPress,
}: {
  readonly track: Track;
  readonly isCurrent: boolean;
  readonly onPress: () => void;
  readonly onLongPress: () => void;
}) {
  const item = { kind: "track", id } as const;
  const download = useDownloadWords(item);
  const spoken = [title, artist, spokenClock(durationSeconds), download].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken.join(", ")}
      accessibilityState={{ selected: isCurrent }}
      className="min-h-14 flex-1 flex-row items-center gap-3 py-2 active:bg-secondary"
      onPress={onPress}
      onLongPress={onLongPress}
    >
      <View className="shrink grow">
        <Name className={`text-body text-foreground ${isCurrent ? "font-bold" : ""}`}>{title}</Name>
        {artist !== "" && <Name className="text-caption text-muted-foreground">{artist}</Name>}
      </View>
      <DownloadMark item={item} />
      <Text className="text-caption text-muted-foreground tabular-nums">
        {clockText(durationSeconds)}
      </Text>
    </Pressable>
  );
}
