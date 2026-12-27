import { colorVariables, type Palette } from "@soundfold/design";
import { type ReactNode, useLayoutEffect, useRef } from "react";

import { useTheme } from "../settings/use-theme.ts";

/**
 * Gives a part of the page theme colors of its own. Those it leaves out stay as they are around it. New
 * ones melt in, except when light turns to dark, because the rest of the page changes at once then.
 */
export function Colors({
  colors,
  className = "",
  children,
}: {
  readonly colors: Partial<Palette>;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const part = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const themeBefore = useRef(theme);
  useLayoutEffect(() => {
    if (themeBefore.current === theme) return;
    themeBefore.current = theme;
    for (const change of part.current?.getAnimations({ subtree: true }) ?? []) {
      if (change instanceof CSSTransition) change.finish();
    }
  }, [theme]);
  return (
    // Text would otherwise inherit the color around it, and not the variable. styles.css does the rest.
    <div
      ref={part}
      data-colors
      // oxlint-disable-next-line shadcn/no-inline-styles -- It holds theme variables only.
      style={colorVariables(colors)}
      className={`text-foreground ${className}`}
    >
      {children}
    </div>
  );
}
