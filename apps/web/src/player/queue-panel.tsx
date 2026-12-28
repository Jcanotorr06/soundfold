import { useLingui } from "@lingui/react/macro";
import { type DragEvent, useState } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { useAddToQueue } from "../library/add-to-queue-items.tsx";
import { endTrackDrag, useDraggedTracks } from "../library/dragged-tracks.ts";
import { QueueList } from "./queue-list.tsx";

const PANEL = "queue-panel";
const BUTTON = "queue-button";

/** For what adds Tracks to the Queue when they are dropped on it. */
function useQueueDrop() {
  const add = useAddToQueue();
  const tracks = useDraggedTracks();
  const [isOver, setIsOver] = useState(false);
  if (!tracks) return {};
  return {
    "data-drop": isOver ? "over" : "ready",
    onDragOver: (event: DragEvent) => {
      // This is what allows the drop.
      event.preventDefault();
      setIsOver(true);
    },
    onDragLeave: ({ currentTarget, relatedTarget }: DragEvent) => {
      if (!(relatedTarget instanceof Node && currentTarget.contains(relatedTarget)))
        setIsOver(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setIsOver(false);
      endTrackDrag();
      void add(tracks, "last");
    },
  } as const;
}

/** Shows where Tracks can be dropped while they are dragged. */
const queueDropClassName =
  "data-drop:outline-2 data-drop:-outline-offset-2 data-drop:outline-dashed data-drop:outline-ring data-[drop=over]:bg-secondary";

/** Opens and closes the Queue beside the page of a wide window. */
export function QueueButton({
  shown,
  show,
}: {
  readonly shown: boolean;
  readonly show: (shown: boolean) => void;
}) {
  const { t } = useLingui();
  const drop = useQueueDrop();
  return (
    <div className={`rounded-full ${queueDropClassName}`} {...drop}>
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
    </div>
  );
}

/**
 * The Queue beside the page, between the navigation and the bottom bar. It comes after the bar for the
 * keyboard, so that nobody has to pass a long Queue to reach the bar.
 */
export function QueuePanel({ close }: { readonly close: () => void }) {
  const { t } = useLingui();
  const drop = useQueueDrop();
  function closeAndGoBack() {
    document.getElementById(BUTTON)?.focus();
    close();
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape in any part of it closes it.
    <aside
      id={PANEL}
      aria-label={t`Queue`}
      className={`fixed end-0 top-(--covered-top) bottom-(--covered-bottom) w-88 border-s bg-background wrap-anywhere max-md:hidden ${queueDropClassName}`}
      {...drop}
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
