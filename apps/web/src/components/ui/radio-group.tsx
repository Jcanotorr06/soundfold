import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const variants = cva("w-full", {
  variants: {
    variant: {
      default: "grid",
      // A few short choices side by side, each a `RadioGroupSegment`.
      segmented: "flex flex-wrap gap-1 rounded-xl bg-secondary p-1",
    },
  },
  defaultVariants: { variant: "default" },
});

export function RadioGroup<Value>({
  className,
  variant,
  ...props
}: RadioGroupPrimitive.Props<Value> & VariantProps<typeof variants>) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      className={cn(variants({ variant }), className)}
      {...props}
    />
  );
}

export function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-item"
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-input bg-background transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-disabled:pointer-events-none data-disabled:opacity-50 aria-invalid:border-destructive data-checked:border-primary motion-reduce:transition-none",
        className,
      )}
      {...props}
    >
      <RadioPrimitive.Indicator
        data-slot="radio-group-indicator"
        className="size-3 rounded-full bg-primary"
      />
    </RadioPrimitive.Root>
  );
}

/** One choice of a segmented group, which has its name inside. */
export function RadioGroupSegment({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="radio-group-segment"
      className={cn(
        "flex min-h-10 grow basis-28 cursor-pointer items-center justify-center rounded-lg px-3 py-1 text-center text-muted-foreground transition-colors select-none hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-checked:bg-background data-checked:font-bold data-checked:text-foreground data-disabled:pointer-events-none data-disabled:opacity-50 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}
