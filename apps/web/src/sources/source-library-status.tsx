import type { SourceKind } from "@soundfold/core";
import { sourceLibraryStatus } from "@soundfold/text";
import { useSource } from "./use-source.ts";

export function SourceLibraryStatus({ kind }: { readonly kind: SourceKind }) {
  const { state: failure } = useSource(kind, (state) =>
    state?.reachability?.showInLibrary ? state.reachability.failure : undefined,
  );
  return failure === undefined ? null : (
    <p className="my-4 text-body text-muted-foreground">{sourceLibraryStatus(kind, failure)}</p>
  );
}
