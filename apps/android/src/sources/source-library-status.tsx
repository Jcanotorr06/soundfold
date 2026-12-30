import type { SourceKind } from "@soundfold/core";
import { sourceLibraryStatus } from "@soundfold/text";
import { Text } from "../components/text.tsx";
import { useSource } from "./use-source.ts";

export function SourceLibraryStatus({ kind }: { readonly kind: SourceKind }) {
  const { state: failure } = useSource(kind, (state) =>
    state?.reachability?.showInLibrary ? state.reachability.failure : undefined,
  );
  return failure === undefined ? null : (
    <Text className="mt-4 text-body text-muted-foreground">
      {sourceLibraryStatus(kind, failure)}
    </Text>
  );
}
