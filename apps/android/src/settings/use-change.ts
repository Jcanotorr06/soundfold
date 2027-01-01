import type { Settings } from "@soundfold/core";

import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

/** Changes a setting. It takes effect even when it can't be saved, and the screen then says so. */
export function useChange() {
  const run = useCommand();
  return (setting: Partial<Settings>) => void run(settings.change(setting));
}
