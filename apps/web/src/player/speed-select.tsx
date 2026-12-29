import { useLingui } from "@lingui/react/macro";
import { speedChoices } from "@soundfold/core";
import { speedText } from "@soundfold/text";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

/** Chooses how fast speech plays. */
export function SpeedSelect({
  name,
  value,
  onChange,
}: {
  readonly name: string;
  readonly value: number;
  readonly onChange: (speed: number) => void;
}) {
  return (
    <NativeSelect
      aria-label={name}
      value={value}
      onChange={({ target }) => onChange(Number(target.value))}
    >
      {speedChoices.map((speed) => (
        <NativeSelectOption key={speed} value={speed}>
          {speedText(speed)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/** The speed of the current Book, which is kept for that Book. */
export function BookSpeed() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const speed = useListening(({ player }) => player.speed) ?? 1;
  if (!core) return null;
  return (
    <SpeedSelect
      name={t`Speed`}
      value={speed}
      onChange={(chosen) => void run(core.commands.player.setSpeed(chosen))}
    />
  );
}
