import { useLingui } from "@lingui/react/macro";
import { speedChoices } from "@soundfold/core";
import { speedText } from "@soundfold/text";
import { View } from "react-native";

import { Select } from "../components/select.tsx";
import { Text } from "../components/text.tsx";
import { useSetting } from "../settings/use-setting.ts";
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

/** The speed of what is played, which is kept for the Book, or for the Show of the Episode. */
export function CurrentSpeed() {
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

/** The speed of every Episode of a Show, on the Show's page. */
export function ShowSpeed({ showId }: { readonly showId: string }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const usual = useSetting((state) => state.showSpeed);
  const speed = useListening(({ showSpeeds }) => showSpeeds.get(showId)) ?? usual;
  if (!core) return null;
  return (
    <View className="mt-6 flex-row items-center gap-3">
      {/* The button says the name too. */}
      <Text importantForAccessibility="no" className="text-body text-foreground">
        {t`Speed`}
      </Text>
      <SpeedSelect
        value={speed}
        onChange={(chosen) => void run(core.commands.player.setShowSpeed(showId, chosen))}
      />
    </View>
  );
}
