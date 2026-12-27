import type { ReactNode } from "react";

// The player's own icons, in the shapes that every player uses.

const icon = (shapes: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    stroke="currentColor"
    strokeWidth={0}
    strokeLinecap="round"
    aria-hidden
  >
    {shapes}
  </svg>
);

export const playIcon = icon(<path d="M7 4.5v15l13-7.5z" />);
export const pauseIcon = icon(<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />);
export const nextIcon = icon(
  <>
    <path d="M5 5v14l10-7z" />
    <path d="M18.5 5v14" strokeWidth={2.4} />
  </>,
);
export const previousIcon = icon(
  <>
    <path d="M19 5v14L9 12z" />
    <path d="M5.5 5v14" strokeWidth={2.4} />
  </>,
);
