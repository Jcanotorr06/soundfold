import { useLingui } from "@lingui/react/macro";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { QueueList } from "./queue-list.tsx";

const PANEL = "queue-panel";
const BUTTON = "queue-button";

/** Opens and closes the Queue beside the page of a wide window. */
export function QueueButton({
  shown,
  show,
}: {
  readonly shown: boolean;
  readonly show: (shown: boolean) => void;
}) {
  const { t } = useLingui();
  return (
    <Button
      id={BUTTON}
      variant="ghost"
      size="icon"
      aria-label={t`Queue`}
      aria-expanded={shown}
      aria-controls={shown ? PANEL : undefined}
      onClick={() => show(!shown)}
    >
      <Icon name="queue" />
    </Button>
  );
}

/**
 * The Queue beside the page, between the navigation and the bottom bar. It comes after the bar for the
 * keyboard, so that nobody has to pass a long Queue to reach the bar.
 */
export function QueuePanel({ close }: { readonly close: () => void }) {
  const { t } = useLingui();
  function closeAndGoBack() {
    document.getElementById(BUTTON)?.focus();
    close();
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape in any part of it closes it.
    <aside
      id={PANEL}
      aria-label={t`Queue`}
      className="fixed end-0 top-(--covered-top) bottom-(--covered-bottom) w-88 border-s bg-background wrap-anywhere max-md:hidden"
      onKeyDown={(event) => {
        // An open menu closes first.
        if (event.key === "Escape" && !document.querySelector("[role=menu]")) closeAndGoBack();
      }}
    >
      <QueueList
        close={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Close the Queue`}
            onClick={closeAndGoBack}
          >
            <Icon name="x" />
          </Button>
        }
      />
    </aside>
  );
}
