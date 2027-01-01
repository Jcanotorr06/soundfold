import { useLingui } from "@lingui/react/macro";
import { speedChoices } from "@soundfold/core";
import { speedText } from "@soundfold/text";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { useSetting } from "../settings/use-setting.ts";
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

/** The speed of what is played, which is kept for the Book, or for the Show of the Episode. */
export function CurrentSpeed() {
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

/** The speed of every Episode of a Show, on the Show's page. */
export function ShowSpeed({ showId }: { readonly showId: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const usual = useSetting((state) => state.showSpeed);
  const speed = useListening(({ showSpeeds }) => showSpeeds.get(showId)) ?? usual;
  if (!core) return null;
  return (
    <div className="mt-6 flex items-center gap-3">
      {/* What is chosen from has the name too. */}
      <span aria-hidden className="text-body">
        {t`Speed`}
      </span>
      <SpeedSelect
        name={t`Speed`}
        value={speed}
        onChange={(chosen) => void run(core.commands.player.setShowSpeed(showId, chosen))}
      />
    </div>
  );
}
