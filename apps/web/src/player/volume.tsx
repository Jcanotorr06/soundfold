import { useLingui } from "@lingui/react/macro";

import { Icon } from "#components/icon.tsx";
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
      <Icon name="speakerHigh" className="size-5 shrink-0" />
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
