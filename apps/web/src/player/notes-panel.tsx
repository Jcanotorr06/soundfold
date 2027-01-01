import { useLingui } from "@lingui/react/macro";
import type { EpisodeInShow } from "@soundfold/core";

import { EpisodeNotes } from "../library/episode-notes.tsx";
import { SidePanel } from "./side-panel.tsx";

/** The notes of the current Episode, beside the page. */
export function NotesPanel({
  episode: { id, showId },
  close,
}: {
  readonly episode: EpisodeInShow;
  readonly close: () => void;
}) {
  const { t } = useLingui();
  return (
    <SidePanel name={t`Notes`} closeName={t`Close the notes`} close={close}>
      {(closeButton) => <EpisodeNotes id={id} showId={showId} inPlayer close={closeButton} />}
    </SidePanel>
  );
}
