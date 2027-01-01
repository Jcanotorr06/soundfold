import { useEffect, useRef, useState } from "react";

/** What a browser starts with, in pixels. */
const NORMAL_TEXT_SIZE = 16;

/** Whether the browser's text is larger than normal. The element must have a size in rem. */
export function useLargerText<Part extends HTMLElement>() {
  const element = useRef<Part>(null);
  const [isLarger, setIsLarger] = useState(false);
  useEffect(() => {
    if (!element.current) return undefined;
    // No event says that the text size changed.
    const observer = new ResizeObserver(() => {
      const { fontSize } = getComputedStyle(document.documentElement);
      setIsLarger(Number.parseFloat(fontSize) > NORMAL_TEXT_SIZE);
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return [element, isLarger] as const;
}
