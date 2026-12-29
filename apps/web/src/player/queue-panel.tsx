import { useLingui } from "@lingui/react/macro";
import { type DragEvent, useState } from "react";

import { useAddToQueue } from "../library/add-to-queue-items.tsx";
import { endTrackDrag, useDraggedTracks } from "../library/dragged-tracks.ts";
import { QueueList } from "./queue-list.tsx";
import { SidePanel, SidePanelButton } from "./side-panel.tsx";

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

/** Opens and closes the Queue. Tracks can be dropped on it. */
export function QueueButton(props: {
  readonly shown: boolean;
  readonly show: (shown: boolean) => void;
}) {
  const { t } = useLingui();
  const drop = useQueueDrop();
  return (
    <div className={`rounded-full ${queueDropClassName}`} {...drop}>
      <SidePanelButton name={t`Queue`} icon="queue" {...props} />
    </div>
  );
}

export function QueuePanel({ close }: { readonly close: () => void }) {
  const { t } = useLingui();
  const drop = useQueueDrop();
  return (
    <SidePanel
      name={t`Queue`}
      closeName={t`Close the Queue`}
      close={close}
      className={queueDropClassName}
      {...drop}
    >
      {(closeButton) => <QueueList close={closeButton} />}
    </SidePanel>
  );
}
