import { Trans } from "@lingui/react/macro";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

/** The main buttons on the page of something with Tracks in it. */
export function PlayButtons({
  onPlay,
  onShuffle,
}: {
  readonly onPlay: () => void;
  readonly onShuffle: () => void;
}) {
  return (
    <>
      <Button size="lg" onClick={onPlay}>
        <Icon name="playFill" />
        <Trans>Play</Trans>
      </Button>
      <Button size="lg" variant="secondary" onClick={onShuffle}>
        <Icon name="shuffle" />
        <Trans>Shuffle</Trans>
      </Button>
    </>
  );
}
