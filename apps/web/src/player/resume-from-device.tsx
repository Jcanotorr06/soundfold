import { Trans } from "@lingui/react/macro";
import { placeToRecover, type RecoverablePlace, type SpokenItem } from "@soundfold/core";
import { placesText, spokenPlaces } from "@soundfold/text";

import { Button } from "#components/ui/button.tsx";

import { useKeptFocus } from "../shell/page.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/**
 * Offers the Place on this device while the server has another one and nobody can tell which was heard last.
 * docs/failures-and-diagnostics.md#progress-cant-be-verified
 */
export function ResumeFromDevice({ item }: { readonly item: SpokenItem }) {
  const places = useListening((state) => placeToRecover(state, item));
  return places && <Offer item={item} places={places} />;
}

function Offer({ item, places }: { readonly item: SpokenItem; readonly places: RecoverablePlace }) {
  const run = useCommand();
  const core = useCore();
  const part = useKeptFocus<HTMLDivElement>();
  return (
    <div ref={part} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="text-body text-muted-foreground tabular-nums">
        <span aria-hidden>{placesText(places)}</span>
        <span className="sr-only">{spokenPlaces(places)}</span>
      </p>
      <Button
        variant="secondary"
        onClick={() => {
          if (core) void run(core.commands.player.resumeFromDevice(item));
        }}
      >
        <Trans>Resume from this device</Trans>
      </Button>
    </div>
  );
}
