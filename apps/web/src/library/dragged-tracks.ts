import type { Track } from "@soundfold/core";
import { type DragEvent, useSyncExternalStore } from "react";
import { createStore } from "zustand/vanilla";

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

export const useDraggedTracks = () =>
  useSyncExternalStore(dragged.subscribe, dragged.getState).tracks;
