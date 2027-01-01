import { accountOf, type SourceKind } from "@soundfold/core";
import { sourceName } from "@soundfold/text";

import { LinkRow } from "../settings/settings-parts.tsx";
import { sourcePaths } from "./source-paths.ts";
import { rowStatusText, SourceStatusLine } from "./source-status.tsx";
import { SourceTile } from "./source-tile.tsx";
import { useSource } from "./use-source.ts";

/** One server in Settings. It opens the server's own screen, or its form while it isn't connected. */
export function SourceRow({ kind }: { readonly kind: SourceKind }) {
  const { state } = useSource(kind);
  if (!state) return null;
  const { page, signIn } = sourcePaths[kind];
  const status = rowStatusText(state);
  return (
    <LinkRow
      isRaised
      to={accountOf(state) ? page : signIn}
      start={{ element: <SourceTile kind={kind} /> }}
      name={sourceName(kind)}
      value={<SourceStatusLine state={state} isSmall text={status} />}
      spokenValue={status}
    />
  );
}
