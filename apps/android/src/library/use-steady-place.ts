import type { LegendListRef } from "@legendapp/list/react-native";
import { type RefObject, useRef } from "react";

/**
 * What a list needs to keep what the listener looks at where it is while the library changes around it.
 * At the top of the list, what is new appears there.
 */
export function useSteadyPlace(list: RefObject<LegendListRef | null>) {
  const headerHeight = useRef(0);
  return {
    onMetricsChange: ({ headerSize }: { readonly headerSize: number }) => {
      headerHeight.current = headerSize;
    },
    maintainVisibleContentPosition: {
      data: true,
      shouldRestorePosition: () => (list.current?.getState().scroll ?? 0) > headerHeight.current,
    },
  };
}
