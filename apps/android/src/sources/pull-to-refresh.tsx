import type { SourceKind } from "@soundfold/core";
import type * as Effect from "effect/Effect";
import { createContext, type ReactNode, useContext, useState } from "react";
import { RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { useCommand } from "../use-command.ts";

export const RefreshContext = createContext<
  ((kind?: SourceKind) => Effect.Effect<void>) | undefined
>(undefined);

interface Pull {
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}
const PullContext = createContext<Pull | undefined>(undefined);

/**
 * Lets the list or screen in it be pulled down, which reads everything of one Source again, or of both. It
 * goes on when another list takes its place. A failure is said where the others of that Source are.
 */
export function PullToRefresh({
  kind,
  children,
}: {
  readonly kind?: SourceKind | undefined;
  readonly children: ReactNode;
}) {
  const refresh = useContext(RefreshContext);
  const run = useCommand();
  const [refreshing, setRefreshing] = useState(false);
  const pull = refresh && {
    refreshing,
    onRefresh: () => {
      if (refreshing) return;
      setRefreshing(true);
      void run(refresh(kind)).then(() => setRefreshing(false));
    },
  };
  // oxlint-disable-next-line react/jsx-no-constructed-context-values -- The React Compiler keeps it.
  return <PullContext.Provider value={pull}>{children}</PullContext.Provider>;
}

/** What a scroller needs so that it can be pulled down, or nothing where that does nothing. */
export function usePullToRefresh() {
  const pull = useContext(PullContext);
  const { top } = useSafeAreaInsets();
  const [primary = "", card = ""] = useCSSVariable(["--primary", "--card"]).map(String);
  if (!pull) return {};
  return {
    refreshControl: (
      <RefreshControl
        {...pull}
        progressViewOffset={top}
        colors={[primary]}
        progressBackgroundColor={card}
      />
    ),
  };
}
