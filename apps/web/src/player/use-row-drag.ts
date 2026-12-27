import { droppedAt, type RowDrag } from "@soundfold/core";
import type { Virtualizer } from "@tanstack/react-virtual";
import { type PointerEvent, useEffect, useEffectEvent, useRef } from "react";

/** Closer to an end of the list than this, in pixels, it scrolls. */
const EDGE = 56;
/** How far it then scrolls in a second, at most, however often the screen is drawn. */
const SPEED = 840;
/** In milliseconds. After a longer wait, the list doesn't jump ahead. */
const LONGEST_FRAME = 100;

/**
 * Moves a row of a long list by its handle. A drag near an end scrolls the list, and Escape cancels
 * it. The list has to keep the dragged row while it scrolls, because a finger's events go to where it
 * first touched.
 */
export function useRowDrag(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  drag: RowDrag | undefined,
  setDrag: (drag: RowDrag | undefined) => void,
  onMove: (from: number, to: number) => void,
) {
  const pointerY = useRef(0);
  const follow = useEffectEvent((seconds: number) => {
    const list = virtualizer.scrollElement;
    if (!list || !drag) return;
    const bounds = list.getBoundingClientRect();
    // In the open player, the list can go on beyond the window.
    const top = Math.max(0, bounds.top);
    const bottom = Math.min(innerHeight, bounds.bottom);
    const y = pointerY.current;
    const over = Math.max(0, y - (bottom - EDGE)) - Math.max(0, top + EDGE - y);
    if (over !== 0) list.scrollBy(0, Math.max(-1, Math.min(1, over / EDGE)) * SPEED * seconds);
    const offset = Math.max(top, Math.min(y, bottom)) - bounds.top + list.scrollTop;
    const row = virtualizer.getVirtualItemForOffset(offset);
    if (!row) return;
    const gap = offset > row.start + row.size / 2 ? row.index + 1 : row.index;
    if (gap !== drag.gap) setDrag({ from: drag.from, gap });
  });
  const drop = useEffectEvent(() => {
    setDrag(undefined);
    if (!drag) return;
    const to = droppedAt(drag);
    if (to !== undefined) onMove(drag.from, to);
  });
  const cancel = useEffectEvent(() => setDrag(undefined));

  const isDragging = drag !== undefined;
  useEffect(() => {
    if (!isDragging) return undefined;
    const stop = new AbortController();
    const { signal } = stop;
    let before: number | undefined;
    let frame = requestAnimationFrame(function next(now) {
      follow(Math.min(now - (before ?? now), LONGEST_FRAME) / 1000);
      before = now;
      frame = requestAnimationFrame(next);
    });
    addEventListener("pointermove", ({ clientY }) => (pointerY.current = clientY), { signal });
    addEventListener("pointerup", () => drop(), { signal });
    addEventListener("pointercancel", () => cancel(), { signal });
    addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape") return;
        // It would also close the list.
        event.stopPropagation();
        cancel();
      },
      { capture: true, signal },
    );
    return () => {
      cancelAnimationFrame(frame);
      stop.abort();
    };
  }, [isDragging]);

  /** Goes on the handle of a row, which needs `touch-none` and `select-none`. */
  return (index: number) => ({
    onPointerDown: ({ button, clientY }: PointerEvent) => {
      if (button !== 0) return;
      pointerY.current = clientY;
      setDrag({ from: index, gap: index });
    },
  });
}
