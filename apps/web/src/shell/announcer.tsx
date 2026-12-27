import { useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";

const said = createStore(() => ({ text: "", count: 0 }));

/** Tells a screen reader that something the listener did is finished, when only the eye could see it. */
export const announce = (text: string) =>
  said.setState(({ count }) => ({ text, count: count + 1 }));

/** Always there, because a screen reader announces only what changes inside it. */
export function Announcer() {
  const { text, count } = useSyncExternalStore(said.subscribe, said.getState);
  return (
    <div aria-live="polite" className="sr-only">
      {/* A new element each time, so that the same words are read again. */}
      <p key={count}>{text}</p>
    </div>
  );
}
