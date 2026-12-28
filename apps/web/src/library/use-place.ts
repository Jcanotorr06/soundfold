import { type RefObject, useLayoutEffect, useState } from "react";

const start = { top: 0, width: 0, columns: 0, columnWidth: 0 };

/** Where a list starts on the page, how wide it is, and which columns the CSS gives a grid. */
export function usePlace(list: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState(start);
  useLayoutEffect(() => {
    function measure() {
      const element = list.current;
      if (!element) return;
      const bounds = element.getBoundingClientRect();
      // Those that fit also depend on the text size.
      const columns = getComputedStyle(element).gridTemplateColumns.split(" ");
      const next = {
        top: Math.round(bounds.top + scrollY),
        width: Math.round(bounds.width),
        columns: columns.length,
        columnWidth: Number.parseFloat(columns[0] ?? "") || 0,
      };
      setPlace((last) =>
        last.top === next.top &&
        last.width === next.width &&
        last.columns === next.columns &&
        last.columnWidth === next.columnWidth
          ? last
          : next,
      );
    }
    measure();
    // Also what appears above a list changes its place, and with it the height of the page.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [list]);
  return place;
}
