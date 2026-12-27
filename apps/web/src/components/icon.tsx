import { type IconName, iconPaths, iconViewBox } from "@soundfold/design";
import type { ComponentProps } from "react";

/** An icon in the color of the text around it. What it sits in says what it is for. */
export function Icon({ name, ...props }: ComponentProps<"svg"> & { readonly name: IconName }) {
  return (
    <svg viewBox={iconViewBox} fill="currentColor" aria-hidden {...props}>
      <path d={iconPaths[name]} />
    </svg>
  );
}
