import { mediumIcons } from "@soundfold/design";
import type { SourceKind } from "@soundfold/core";

import { Icon } from "#components/icon.tsx";

/** Stands for a server, in place of its own logo. */
export function SourceTile({ kind }: { readonly kind: SourceKind }) {
  return (
    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-secondary">
      <Icon name={mediumIcons[kind === "music" ? "music" : "audiobook"].icon} className="size-6" />
    </span>
  );
}
