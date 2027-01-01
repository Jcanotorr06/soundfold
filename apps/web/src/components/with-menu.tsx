import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "#components/ui/context-menu.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";

/** The button that opens an item's menu. */
export function MenuButton({
  name,
  items,
}: {
  /** What the menu is for, such as a title. */
  readonly name: string;
  readonly items: ReactNode;
}) {
  const { t } = useLingui();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={t`More for ${name}`} />}
      >
        <Icon name="dotsThreeVertical" />
      </DropdownMenuTrigger>
      <DropdownMenuContent>{items}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** An item with a menu: on its button, and also on holding or right-clicking the item. */
export function WithMenu({
  name,
  items,
  className,
  belowCover = false,
  children,
}: {
  readonly name: string;
  readonly items: ReactNode;
  readonly className: string;
  /** Puts the button beside the text under a square cover, instead of after everything. */
  readonly belowCover?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger className={className}>
        {children}
        {/* The margin is as large as the item is wide, and so is the cover. */}
        <div className={belowCover ? "absolute -end-3 top-1 mt-[100%]" : ""}>
          <MenuButton name={name} items={items} />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{items}</ContextMenuContent>
    </ContextMenu>
  );
}
