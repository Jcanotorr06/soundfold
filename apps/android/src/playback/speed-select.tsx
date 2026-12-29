import { useLingui } from "@lingui/react/macro";
import { speedChoices } from "@soundfold/core";
import { speedText } from "@soundfold/text";

import { Select } from "../components/select.tsx";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/** Chooses how fast speech plays. */
export function SpeedSelect({
  value,
  onChange,
}: {
  readonly value: number;
  readonly onChange: (speed: number) => void;
}) {
  const { t } = useLingui();
  return (
    <Select
      name={t`Speed`}
      value={value}
      options={speedChoices.map((speed) => ({ value: speed, label: speedText(speed) }))}
      onChange={onChange}
    />
  );
}

/** The speed of the current Book, which is kept for that Book. */
export function BookSpeed() {
  const run = useCommand();
  const core = useCore();
  const speed = useListening(({ player }) => player.speed) ?? 1;
  if (!core) return null;
  return (
    <SpeedSelect
      value={speed}
      onChange={(chosen) => void run(core.commands.player.setSpeed(chosen))}
    />
  );
}
