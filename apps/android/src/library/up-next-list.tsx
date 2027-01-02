import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useLingui } from "@lingui/react/macro";
import { moveUpNext, type UpNextEpisode } from "@soundfold/core";
import * as Result from "effect/Result";
import { type ReactElement, type ReactNode, useRef, useState } from "react";
import { AccessibilityInfo, type HostInstance, useWindowDimensions, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { type MenuItem, WithMenu } from "../components/menu.tsx";
import { Text } from "../components/text.tsx";
import { useDownloadedIds } from "../downloads/use-downloads.ts";
import { useCore, useUpNext } from "../playback/use-player.ts";
import { useRowDrag } from "../playback/use-row-drag.ts";
import { useCoveredScroller } from "../shell/bar-heights.ts";
import { usePullToRefresh } from "../sources/pull-to-refresh.tsx";
import { useCommand } from "../use-command.ts";
import { useNothingDownloaded } from "./downloaded-filter.tsx";
import { EpisodeLink, PlayEpisode } from "./episode-list.tsx";
import { useDownloadedOnly } from "./use-library.ts";
import { useShowsLibrary } from "./use-shows-library.ts";

const EMPTY: ReadonlyArray<UpNextEpisode> = [];

/** A library header scrolls with the rows. In the player, these rows have their own scroller. */
export function UpNextList({ header }: { readonly header?: ReactElement }) {
  const { t } = useLingui();
  const core = useCore();
  const run = useCommand();
  const saved = useUpNext();
  const downloaded = useDownloadedIds("episode");
  const downloadedOnly = useDownloadedOnly();
  const nothingDownloaded = useNothingDownloaded();
  const shownOf = (all: ReadonlyArray<UpNextEpisode> | undefined) =>
    downloadedOnly ? all?.filter(({ id }) => downloaded.has(id)) : all;
  const [started, setStarted] = useState<ReadonlyArray<UpNextEpisode>>();
  const episodes = started ?? shownOf(saved) ?? EMPTY;
  const box = useRef<HostInstance>(null);
  const headerHeight = useRef(0);
  const { fontScale } = useWindowDimensions();
  const pull = usePullToRefresh();
  const { ref, covered, onFocus, onBlur } = useCoveredScroller<LegendListRef>();

  async function move(from: number, to: number) {
    const edit = moveUpNext(episodes, from, to);
    if (!core || !edit) return;
    const done = await run(core.commands.upNext(edit));
    const order = shownOf(core.upNext?.state.getState());
    const index = order?.findIndex(({ id }) => id === edit.episodeId) ?? -1;
    if (Result.isSuccess(done) && done.success && order && index >= 0) {
      AccessibilityInfo.announceForAccessibility(t`Moved to ${index + 1} of ${order.length}`);
    }
  }
  async function remove(episodeId: string) {
    if (!core) return;
    const done = await run(core.commands.upNext({ kind: "remove", episodeId }));
    if (Result.isSuccess(done) && done.success) {
      AccessibilityInfo.announceForAccessibility(t`Removed from Up Next`);
    }
  }
  const { drag, handleProps } = useRowDrag(
    ref,
    box,
    episodes.length,
    (from, to) => void move(from, to),
    () => headerHeight.current,
  );

  return (
    <View
      ref={box}
      className={header ? "flex-1 bg-background" : "flex-1"}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <LegendList
        ref={ref}
        {...pull}
        nestedScrollEnabled
        data={episodes}
        keyExtractor={({ id }) => id}
        extraData={[drag, episodes]}
        alwaysRender={{ indices: drag ? [drag.from] : [] }}
        estimatedItemSize={88 * fontScale}
        onMetricsChange={({ headerSize }) => {
          headerHeight.current = headerSize;
        }}
        contentContainerStyle={header ? { paddingBottom: covered + 32 } : undefined}
        ListHeaderComponent={
          header ?? (
            <Text
              accessibilityRole="header"
              className="py-2 text-title text-foreground"
            >{t`Up Next`}</Text>
          )
        }
        ListEmptyComponent={
          saved ? (
            <Text className={`py-3 text-body text-muted-foreground ${header ? "px-gutter" : ""}`}>
              {(saved.length > 0 && nothingDownloaded) || t`No Episodes in Up Next.`}
            </Text>
          ) : null
        }
        renderItem={({ item, index }) => {
          const handle = handleProps(index);
          return (
            <View
              className={`${header ? "px-gutter" : "pe-3"} ${drag?.from === index ? "opacity-50" : ""}`}
            >
              <UpNextRow
                id={item.id}
                items={() => [
                  ...(index === 0
                    ? []
                    : [{ name: t`Move up`, onPress: () => void move(index, index - 1) }]),
                  ...(index === episodes.length - 1
                    ? []
                    : [{ name: t`Move down`, onPress: () => void move(index, index + 1) }]),
                  { name: t`Remove`, onPress: () => void remove(item.id) },
                ]}
              >
                <View
                  importantForAccessibility="no-hide-descendants"
                  testID={`up-next-handle-${index + 1}`}
                  className="-ms-3 min-h-14 w-12 items-center justify-center self-stretch"
                  {...handle}
                  onResponderGrant={(event) => {
                    setStarted(episodes);
                    return handle.onResponderGrant(event);
                  }}
                  onResponderRelease={() => {
                    handle.onResponderRelease();
                    setStarted(undefined);
                  }}
                  onResponderTerminate={() => {
                    handle.onResponderTerminate();
                    setStarted(undefined);
                  }}
                >
                  <Icon name="dotsSixVertical" color="--muted-foreground" />
                </View>
              </UpNextRow>
              {(drag?.gap === index ||
                (drag?.gap === episodes.length && index === episodes.length - 1)) && (
                <View
                  pointerEvents="none"
                  className={`absolute inset-x-0 h-0.5 bg-primary ${drag.gap === index ? "top-0" : "bottom-0"}`}
                />
              )}
            </View>
          );
        }}
      />
    </View>
  );
}

function UpNextRow({
  id,
  items,
  children,
}: {
  readonly id: string;
  readonly items: () => ReadonlyArray<MenuItem>;
  readonly children: ReactNode;
}) {
  const { t } = useLingui();
  const episode = useShowsLibrary((library) => library.episode(id));
  const name = episode?.title ?? t`Episode unavailable`;
  return (
    <WithMenu
      name={name}
      items={items}
      className="min-h-14 flex-row items-center border-b border-border"
    >
      {(openMenu) => (
        <>
          {children}
          {episode ? (
            <>
              <EpisodeLink episode={episode} withShow onHold={openMenu} />
              <PlayEpisode episode={episode} />
            </>
          ) : (
            <Text className="shrink grow py-3 text-body text-foreground">{name}</Text>
          )}
        </>
      )}
    </WithMenu>
  );
}
