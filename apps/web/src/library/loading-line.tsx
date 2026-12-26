import { useLingui } from "@lingui/react/macro";

import { useMusicLibrary } from "./use-music-library.ts";

/** How much of the library has arrived, the first time that it loads. */
export function LoadingLine() {
  const { t } = useLingui();
  const share = useMusicLibrary(({ state }) =>
    state.getState().status === "loading" ? state.getState().share : undefined,
  );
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
