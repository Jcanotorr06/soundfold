import type { ComponentProps, ReactNode } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useKeptFocus } from "../shell/page.tsx";

const PANEL = "side-panel";
const BUTTON = "side-panel-button";

/** Opens and closes the list of what is played, beside the page of a wide window. */
export function SidePanelButton({
  name,
  icon,
  shown,
  show,
  buttonId = BUTTON,
}: {
  readonly name: string;
  readonly icon: ComponentProps<typeof Icon>["name"];
  readonly shown: boolean;
  readonly show: (shown: boolean) => void;
  readonly buttonId?: string;
}) {
  return (
    <Button
      id={buttonId}
      variant="ghost"
      size="icon"
      aria-label={name}
      aria-expanded={shown}
      aria-controls={shown ? PANEL : undefined}
      onClick={() => show(!shown)}
    >
      <Icon name={icon} />
    </Button>
  );
}

/**
 * A list beside the page, between the navigation and the bottom bar. It comes after the bar for the
 * keyboard, so that nobody has to pass a long list to reach the bar.
 */
export function SidePanel({
  name,
  closeName,
  close,
  buttonId = BUTTON,
  className = "",
  children,
  ...props
}: Omit<ComponentProps<"aside">, "children"> & {
  readonly name: string;
  readonly closeName: string;
  readonly close: () => void;
  readonly buttonId?: string;
  /** Draws the list, with the button that closes the panel in it. */
  readonly children: (closeButton: ReactNode) => ReactNode;
}) {
  const panel = useKeptFocus<HTMLElement>();
  function closeAndGoBack() {
    document.getElementById(buttonId)?.focus();
    close();
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape in any part of it closes it.
    <aside
      ref={panel}
      id={PANEL}
      aria-label={name}
      className={`fixed end-0 top-(--covered-top) bottom-(--covered-bottom) w-88 border-s bg-background wrap-anywhere max-md:hidden ${className}`}
      {...props}
      onKeyDown={(event) => {
        // An open menu closes first.
        if (event.key === "Escape" && !document.querySelector("[role=menu]")) closeAndGoBack();
      }}
    >
      {children(
        <Button variant="ghost" size="icon" aria-label={closeName} onClick={closeAndGoBack}>
          <Icon name="x" />
        </Button>,
      )}
    </aside>
  );
}
