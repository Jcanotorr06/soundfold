import { droppedAt, type RowDrag } from "@soundfold/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import type { GestureResponderEvent, HostInstance } from "react-native";

/** Closer to an end of the list than this, in dp, it scrolls. */
const EDGE = 64;
/** How far it then scrolls in each frame, at most. */
const STEP = 12;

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
) {
  const [drag, setDrag] = useState<RowDrag>();
  /** Where the finger is, from the top of the screen. */
  const fingerY = useRef(0);

  const follow = useEffectEvent(() => {
    const state = list.current?.getState();
    const bounds = box.current?.getBoundingClientRect();
    if (!state || !bounds || !drag) return;
    const y = Math.max(0, Math.min(bounds.height, fingerY.current - bounds.top));
    const over = Math.max(0, y - (bounds.height - EDGE)) - Math.max(0, EDGE - y);
    const furthest = Math.max(0, state.contentLength - state.scrollLength);
    const scroll = Math.max(0, Math.min(furthest, state.scroll + (over / EDGE) * STEP));
    if (Math.abs(scroll - state.scroll) >= 1)
      void list.current?.scrollToOffset({ offset: scroll, animated: false });
    // The rows' own heights decide, because long titles wrap.
    let gap = Math.max(0, state.start);
    while (
      gap < count &&
      state.positionAtIndex(gap) + state.sizeAtIndex(gap) / 2 < state.scroll + y
    ) {
      gap += 1;
    }
    if (gap !== drag.gap) setDrag({ from: drag.from, gap });
  });

  const isDragging = drag !== undefined;
  useEffect(() => {
    if (!isDragging) return undefined;
    let frame = requestAnimationFrame(function next() {
      follow();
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
