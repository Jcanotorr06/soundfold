import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { createContext, use, useLayoutEffect, useRef } from "react";

/** Which tab is chosen, so that a row of them knows when that changes. */
const Chosen = createContext<unknown>(undefined);

export function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  const chosen: unknown = props.value;
  return (
    <Chosen value={chosen}>
      <TabsPrimitive.Root data-slot="tabs" className={cn("block", className)} {...props} />
    </Chosen>
  );
}

/** Scrolls a row sideways until all of a tab is in view, or its start if it is wider than the row. */
function reveal(row: HTMLElement, tab: Element | null) {
  if (tab === null) return;
  // The space at the ends of the row also shows some of the next tab, and all of the focus outline.
  const room = Number.parseFloat(getComputedStyle(row).paddingInlineStart);
  const seen = row.getBoundingClientRect();
  const { left, right } = tab.getBoundingClientRect();
  const before = left - seen.left - room;
  const after = right - seen.right + room;
  if (before < 0 || after > 0) row.scrollLeft += before < 0 ? before : Math.min(before, after);
}

const listVariants = cva(
  // It scrolls to the edges of the window. The padding above and below keeps focus outlines whole,
  // which scrolling would cut off.
  "no-scrollbar -mx-gutter -my-1 flex overflow-x-auto py-1",
  {
    variants: {
      variant: {
        default: "gap-2 px-gutter",
        // With the padding of the first tab, its word starts where the page does.
        underline: "px-[calc(var(--spacing-gutter)-(--spacing(3)))]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

/** One line of tabs, on a page or in a part of one that has the page's gutter. */
export function TabsList({
  className,
  variant,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof listVariants>) {
  const list = useRef<HTMLDivElement>(null);
  const chosen = use(Chosen);
  useLayoutEffect(() => {
    if (chosen === undefined) return;
    const row = list.current;
    const tab = row?.querySelector("[data-active]");
    if (!row || !tab) return;
    // It is told at once, and again when the window or the text gets another size.
    const sizes = new ResizeObserver(() => reveal(row, tab));
    sizes.observe(row);
    sizes.observe(tab);
    return () => sizes.disconnect();
  }, [chosen]);
  return (
    <TabsPrimitive.List
      ref={list}
      data-slot="tabs-list"
      className={cn(listVariants({ variant }), className)}
      onFocus={({ currentTarget, target }) => {
        // Moving a tab that is being clicked would take it away from the pointer.
        if (target.matches(":focus-visible")) reveal(currentTarget, target);
      }}
      onClick={({ currentTarget, target }) => {
        if (target instanceof Element) reveal(currentTarget, target.closest("[role=tab]"));
      }}
      {...props}
    />
  );
}

const variants = cva(
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default:
          "min-h-9 gap-2 rounded-full bg-secondary px-5 py-1.5 text-secondary-foreground hover:bg-secondary/70 data-active:bg-primary data-active:text-primary-foreground data-active:hover:bg-primary",
        // For tabs inside a tab.
        underline:
          "min-h-11 border-y-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground data-active:border-b-primary data-active:font-bold data-active:text-foreground",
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
