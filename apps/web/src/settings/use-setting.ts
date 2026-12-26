import { useSyncExternalStore } from "react";

import { settings } from "../start-up.ts";

type State = ReturnType<typeof settings.state.getState>;

export const useSetting = <A>(select: (state: State) => A) =>
  useSyncExternalStore(settings.state.subscribe, () => select(settings.state.getState()));
