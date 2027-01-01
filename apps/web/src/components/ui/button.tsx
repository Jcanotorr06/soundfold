import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const variants = cva(
  "group/button inline-flex items-center justify-center rounded-full border border-transparent bg-clip-padding text-center transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-destructive motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline: "border-border bg-background hover:bg-muted aria-expanded:bg-muted",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/70",
        ghost: "hover:bg-muted aria-expanded:bg-muted",
        toggle: "hover:bg-muted aria-pressed:bg-secondary aria-pressed:text-primary",
        destructive: "bg-card text-destructive hover:bg-secondary",
        // Stands by itself at the end of a page, for what can't be undone.
        // At large text in a narrow `@container`, its words need the room.
        "destructive-outline":
          "border-destructive text-destructive hover:bg-secondary @max-[16rem]:px-2",
        link: "text-link underline underline-offset-4 hover:text-foreground",
      },
      size: {
        default:
          "min-h-11 gap-2 px-6 py-2 has-data-[icon=inline-end]:pe-5 has-data-[icon=inline-start]:ps-5",
        xs: "min-h-7 gap-1 px-3 py-0.5 text-xs has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "min-h-9 gap-1.5 px-4 py-1 text-sm has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3 [&_svg:not([class*='size-'])]:size-4",
        lg: "min-h-13 gap-2 px-8 py-2 text-lg has-data-[icon=inline-end]:pe-6 has-data-[icon=inline-start]:ps-6",
        icon: "size-11 shrink-0",
        // In a narrow window, the see-through border leaves a circle smaller than what responds to a tap.
        "icon-inset": "size-11 shrink-0 max-md:border-[0.125rem]",
        "icon-xs": "size-7 shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-9 shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-13 shrink-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/** The button's classes. Put them on a `Link` that looks like a button, because `Button` is always announced as one. */
export function buttonVariants(props?: Parameters<typeof variants>[0]) {
  // Without cn, a class such as border-transparent stays beside the one that overrides it.
  return cn(variants(props));
}

export function Button({
  className,
  variant,
  size,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  );
}
