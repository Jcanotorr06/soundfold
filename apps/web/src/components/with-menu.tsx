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
  buttonClassName,
  children,
}: {
  readonly name: string;
  readonly items: ReactNode;
  readonly className: string;
  /** Where the button goes. */
  readonly buttonClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger className={className}>
        {children}
        <div className={buttonClassName}>
          <MenuButton name={name} items={items} />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>{items}</ContextMenuContent>
    </ContextMenu>
  );
}
