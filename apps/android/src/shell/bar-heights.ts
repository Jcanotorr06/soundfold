import { createContext, useContext, useEffect, useRef } from "react";
import type { FocusEvent, HostInstance, ScrollViewInstance } from "react-native";

interface BarHeights {
  /** How much of a screen's lower edge the collapsed player and a notice float over, in dp. */
  readonly covered: number;
  readonly setCovered: (height: number) => void;
  readonly setNavigation: (height: number) => void;
  /** Whether the three lines of Home have scrolled away. Until then, Home has no collapsed player. */
  readonly isPastLines: boolean;
  readonly setPastLines: (isPast: boolean) => void;
}

export const BarHeightsContext = createContext<BarHeights>({
  covered: 0,
  setCovered: () => {},
  setNavigation: () => {},
  isPastLines: false,
  setPastLines: () => {},
});

/** How much of it is behind what floats over the screen, in dp. */
const hiddenPart = (part: HostInstance, scroller: ScrollViewInstance, covered: number) =>
  part.getBoundingClientRect().bottom - (scroller.getBoundingClientRect().bottom - covered);

function showWhole(part: HostInstance, scroller: ScrollViewInstance, covered: number) {
  const hidden = hiddenPart(part, scroller, covered);
  if (hidden > 0) scroller.scrollTo({ y: scroller.scrollTop + hidden });
}

/**
 * What every screen that scrolls needs, because the collapsed player and a notice float over its lower
 * edge. Leave `covered` free after its end, and give the rest to what scrolls.
 *
 * It scrolls what has focus clear of them, such as a text box, or a button reached with a keyboard.
 * Android itself scrolls only as far as the screen's own edge, which is behind the card.
 */
export function useCoveredScroller<
  Scroller extends { getNativeScrollRef: () => ScrollViewInstance | null },
>() {
  const { covered } = useContext(BarHeightsContext);
  const ref = useRef<Scroller>(null);
  const focused = useRef<HostInstance>(null);
  const coveredBefore = useRef(covered);

  // A card or a notice that appears can cover what already has focus.
  useEffect(() => {
    const scroller = ref.current?.getNativeScrollRef();
    const before = coveredBefore.current;
    coveredBefore.current = covered;
    const part = focused.current;
    if (!scroller || !part) return;
    // If it was out of sight already, the listener has scrolled away from it.
    if (hiddenPart(part, scroller, before) < 1) showWhole(part, scroller, covered);
  }, [covered]);

  return {
    covered,
    ref,
    onFocus: ({ target }: FocusEvent) => {
      if (target === undefined || typeof target === "number") return;
      focused.current = target;
      const scroller = ref.current?.getNativeScrollRef();
      if (scroller) showWhole(target, scroller, covered);
    },
    onBlur: () => {
      focused.current = null;
    },
  };
}
