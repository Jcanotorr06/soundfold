import { useLingui } from "@lingui/react/macro";

import { type LibraryKind, useLibrary } from "./use-library.ts";

/** How much of a library has arrived, the first time that it loads. */
export function LoadingLine({ library = "music" }: { readonly library?: LibraryKind }) {
  const share = useLibrary(library, ({ state }) =>
    state.getState().status === "loading" ? state.getState().share : undefined,
  );
  return <LoadingShare share={share} />;
}

/** The same line for any share, or nothing while nothing loads. */
export function LoadingShare({ share }: { readonly share: number | undefined }) {
  const { t } = useLingui();
  return (
    // Always as high, so that nothing moves when it goes.
    <div className="h-1">
      {share !== undefined && (
        <progress
          aria-label={t`Loading your library`}
          value={share}
          className="block h-1 w-full appearance-none overflow-hidden rounded-full bg-secondary [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-secondary [&::-webkit-progress-value]:bg-primary"
        />
      )}
    </div>
  );
}
