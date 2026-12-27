import { cn } from "cn";
import type { ComponentProps } from "react";

import { Icon } from "#components/icon.tsx";

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <div data-slot="native-select-wrapper" className={cn("relative w-fit", className)}>
      <select
        data-slot="native-select"
        className="min-h-11 w-full min-w-0 appearance-none rounded-full border border-input bg-background ps-5 pe-11 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
        {...props}
      />
      <Icon
        name="caretDown"
        className="pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2"
      />
    </div>
  );
}

// The browser draws the open list in its own colors.
export function NativeSelectOption({ className, ...props }: ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-background text-foreground", className)}
      {...props}
    />
  );
}
