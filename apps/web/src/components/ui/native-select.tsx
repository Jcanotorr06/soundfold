import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentProps } from "react";

import { Icon } from "#components/icon.tsx";

const variants = cva(
  "w-full min-w-0 appearance-none rounded-full border border-input bg-background text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "min-h-11 ps-5 pe-11",
        // Smaller, for the order of a list, and as wide as the chosen one where the browser can.
        sort: "field-sizing-content min-h-9 ps-9 pe-4",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function NativeSelect({
  className,
  variant,
  ...props
}: ComponentProps<"select"> & VariantProps<typeof variants>) {
  return (
    <div data-slot="native-select-wrapper" className={cn("relative w-fit", className)}>
      <select data-slot="native-select" className={variants({ variant })} {...props} />
      <Icon
        name={variant === "sort" ? "arrowsDownUp" : "caretDown"}
        className={cn(
          "pointer-events-none absolute top-1/2 size-4 -translate-y-1/2",
          variant === "sort" ? "start-3.5" : "end-4",
        )}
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
