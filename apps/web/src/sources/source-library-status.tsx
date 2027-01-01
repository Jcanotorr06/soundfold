import { libraryStatusReason, type SourceKind } from "@soundfold/core";
import { sourceLibraryStatus } from "@soundfold/text";
import { useSource } from "./use-source.ts";

export function SourceLibraryStatus({
  kind,
  onHome,
}: {
  readonly kind: SourceKind;
  readonly onHome?: true;
}) {
  const { state: failure } = useSource(kind, (state) => libraryStatusReason(state, onHome));
  return (
    <output className="block">
      {failure !== undefined && (
        <span className="my-4 block text-body text-muted-foreground">
          {sourceLibraryStatus(kind, failure)}
        </span>
      )}
    </output>
  );
}
