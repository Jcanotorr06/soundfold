import { useEffect, useState } from "react";

/** The time that dates are compared with. It moves on when a day ends, so that "Today" doesn't last. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1000, midnight - Date.now()));
    return () => clearTimeout(timer);
  }, [now]);
  return now;
}
