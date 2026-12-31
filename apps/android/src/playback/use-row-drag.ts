import { droppedAt, type RowDrag } from "@soundfold/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { type GestureResponderEvent, type HostInstance, useWindowDimensions } from "react-native";

/** Closer to an end of the list than this, in dp, it scrolls. */
const EDGE = 64;
/** How far it then scrolls in a second, at most, however often the screen is drawn. */
const SPEED = 720;
/** In milliseconds. After a longer wait, the list doesn't jump ahead. */
const LONGEST_FRAME = 100;

/**
 * Moves a row of a long list by its handle. A drag near an end scrolls the list. The list has to keep
 * the dragged row while it scrolls, because a finger's events go to where it first touched.
 */
export function useRowDrag(
  list: RefObject<LegendListRef | null>,
  /** What the list is in, and fills. */
  box: RefObject<HostInstance | null>,
  count: number,
  onMove: (from: number, to: number) => void,
  getHeaderHeight?: () => number,
) {
  const [drag, setDrag] = useState<RowDrag>();
  /** Where the finger is, from the top of the screen. */
  const fingerY = useRef(0);

  const { height: screenHeight } = useWindowDimensions();
  const follow = useEffectEvent((seconds: number) => {
    const state = list.current?.getState();
    const bounds = box.current?.getBoundingClientRect();
    if (!state || !bounds || !drag) return;
    // The list can go on beyond the screen.
    const top = Math.max(0, -bounds.top);
    const bottom = Math.min(bounds.height, screenHeight - bounds.top);
    const y = Math.max(top, Math.min(bottom, fingerY.current - bounds.top));
    const over = Math.max(0, y - (bottom - EDGE)) - Math.max(0, top + EDGE - y);
    const furthest = Math.max(0, state.contentLength - state.scrollLength);
    const scroll = Math.max(0, Math.min(furthest, state.scroll + (over / EDGE) * SPEED * seconds));
    if (Math.abs(scroll - state.scroll) >= 1)
      void list.current?.scrollToOffset({ offset: scroll, animated: false });
    // The rows' own heights decide, because long titles wrap at larger text sizes.
    const offset = state.scroll + y - (getHeaderHeight?.() ?? 0);
    let gap = Math.max(0, state.start);
    while (gap < count && state.positionAtIndex(gap) + state.sizeAtIndex(gap) / 2 < offset) {
      gap += 1;
    }
    if (gap !== drag.gap) setDrag({ from: drag.from, gap });
  });

  const isDragging = drag !== undefined;
  useEffect(() => {
    if (!isDragging) return undefined;
    let before: number | undefined;
    let frame = requestAnimationFrame(function next(now) {
      follow(Math.min(now - (before ?? now), LONGEST_FRAME) / 1000);
      before = now;
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [isDragging]);

  function drop() {
    setDrag(undefined);
    if (!drag) return;
    const to = droppedAt(drag);
    if (to !== undefined) onMove(drag.from, to);
  }

  return {
    drag,
    /** Goes on the handle of a row. */
    handleProps: (index: number) => ({
      onStartShouldSetResponder: () => true,
      onResponderTerminationRequest: () => false,
      onResponderGrant: ({ nativeEvent }: GestureResponderEvent) => {
        fingerY.current = nativeEvent.pageY;
        setDrag({ from: index, gap: index });
        // Stops Android from taking the finger, to scroll the list or the screen.
        return true;
      },
      onResponderMove: ({ nativeEvent }: GestureResponderEvent) => {
        fingerY.current = nativeEvent.pageY;
      },
      onResponderRelease: drop,
      onResponderTerminate: () => setDrag(undefined),
    }),
  };
}
