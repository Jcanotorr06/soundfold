import { useLingui } from "@lingui/react/macro";

import { Slider } from "#components/ui/slider.tsx";

import { useSetting } from "../settings/use-setting.ts";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";

/** How loud Soundfold is, apart from the computer's own volume. It is remembered. */
export function Volume() {
  const { t } = useLingui();
  const run = useCommand();
  const volume = useSetting((state) => state.volume);
  function describe(value: number) {
    const percent = Math.round(value * 100);
    return t`${percent}%`;
  }
  return (
    <div className="flex items-center gap-3">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="size-5 shrink-0"
      >
        <path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
      </svg>
      <Slider
        aria-label={t`Volume`}
        value={volume}
        min={0}
        max={1}
        step={0.05}
        largeStep={0.2}
        valueText={describe}
        onValueChange={(next) => void run(settings.change({ volume: next }))}
      />
    </div>
  );
}
