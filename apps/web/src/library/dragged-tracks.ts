import type { Track } from "@soundfold/core";
import { type DragEvent, useState, useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";

import { useAddToQueue } from "./add-to-queue-items.tsx";

/** Firefox only starts a drag that carries something. The Tracks themselves stay in the app. */
const KIND = "application/x-soundfold-tracks";

const dragged = createStore<{ readonly tracks?: ReadonlyArray<Track> }>(() => ({}));

export function startTrackDrag(
  { dataTransfer }: DragEvent,
  tracks: ReadonlyArray<Track>,
  /** What follows the pointer. */
  label: HTMLElement,
) {
  dataTransfer.setData(KIND, "");
  dataTransfer.effectAllowed = "copy";
  dataTransfer.setDragImage(label, 0, 0);
  dragged.setState({ tracks }, true);
}

export const endTrackDrag = () => dragged.setState({}, true);

/** For what adds Tracks to the Queue when they are dropped on it. */
export function useQueueDrop() {
  const add = useAddToQueue();
  const { tracks } = useSyncExternalStore(dragged.subscribe, dragged.getState);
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
export const queueDropClassName =
  "data-drop:outline-2 data-drop:-outline-offset-2 data-drop:outline-dashed data-drop:outline-ring data-[drop=over]:bg-secondary";
