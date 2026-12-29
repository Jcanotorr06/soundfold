import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { cn } from "cn";

import { Icon } from "#components/icon.tsx";

/** What a menu looks like, whatever opens it. */
export const menuClassName =
  "max-h-(--available-height) min-w-48 max-w-[min(20rem,var(--available-width))] origin-(--transform-origin) overflow-y-auto rounded-2xl border bg-popover p-1 text-popover-foreground shadow-lg duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:duration-0";

export const DropdownMenu = MenuPrimitive.Root;

/** Connects one menu to many triggers, so that a long list doesn't need a menu for each row. */
export const createDropdownMenuHandle = MenuPrimitive.createHandle;

export function DropdownMenuTrigger<Payload>(props: MenuPrimitive.Trigger.Props<Payload>) {
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />;
}

export function DropdownMenuContent({ className, ...props }: MenuPrimitive.Popup.Props) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align="end"
        side="bottom"
        sideOffset={4}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(menuClassName, className)}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

const itemClassName =
  "flex min-h-11 cursor-default items-center rounded-xl px-4 py-2 text-body outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring";

/** Also for a context menu. */
export function DropdownMenuItem({
  className,
  variant,
  ...props
}: MenuPrimitive.Item.Props & { readonly variant?: "destructive" }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(
        itemClassName,
        variant === "destructive" && "text-destructive data-highlighted:text-destructive",
        className,
      )}
      {...props}
    />
  );
}

/** An item that opens a menu of its own. Also for a context menu. */
export const DropdownMenuSub = MenuPrimitive.SubmenuRoot;

export function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props) {
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      className={cn(
        itemClassName,
        "justify-between gap-4 data-popup-open:bg-accent data-popup-open:text-accent-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <Icon name="caretDown" className="size-4 shrink-0 -rotate-90 rtl:rotate-90" />
    </MenuPrimitive.SubmenuTrigger>
  );
}

export function DropdownMenuSubContent({ className, ...props }: MenuPrimitive.Popup.Props) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align="start"
        side="inline-end"
        // Its first item lines up with the one that opened it.
        alignOffset={-5}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-sub-content"
          className={cn(menuClassName, className)}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}
