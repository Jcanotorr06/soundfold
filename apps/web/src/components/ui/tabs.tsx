import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

export function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("block", className)} {...props} />;
}

export function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn("flex flex-wrap gap-2", className)}
      {...props}
    />
  );
}

const variants = cva(
  "inline-flex min-h-11 items-center justify-center py-2 transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default:
          "rounded-full bg-secondary px-6 text-secondary-foreground hover:bg-secondary/70 data-active:bg-primary data-active:text-primary-foreground data-active:hover:bg-primary",
        // For tabs inside a tab.
        underline:
          "border-y-2 border-transparent px-3 text-muted-foreground hover:text-foreground data-active:border-b-primary data-active:font-bold data-active:text-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function TabsTrigger({
  className,
  variant,
  ...props
}: TabsPrimitive.Tab.Props & VariantProps<typeof variants>) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={cn(variants({ variant }), className)}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn(
        "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
        className,
      )}
      {...props}
    />
  );
}
