import { Trans, useLingui } from "@lingui/react/macro";
import type { Settings } from "@soundfold/core";
import { useId } from "react";

import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group.tsx";

import { Page } from "../shell/page.tsx";
import { SourceSettings } from "../sources/source-settings.tsx";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { useSetting } from "./use-setting.ts";

export function SettingsPage() {
  const { t } = useLingui();
  const run = useCommand();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  const replayGain = useSetting((state) => state.replayGain);
  const saved = useSetting((state) => state.saved);
  // It takes effect even when it can't be saved, and the page then says so.
  const change = (setting: Partial<Settings>) => void run(settings.change(setting));
  return (
    <Page name={t`Settings`}>
      <Choice
        name={t`Appearance`}
        value={theme}
        options={[
          { value: "device", label: t`Follow the device` },
          { value: "light", label: t`Light` },
          { value: "dark", label: t`Dark` },
        ]}
        onChange={(value) => change({ theme: value })}
      />
      <Choice
        name={t`Reduce motion`}
        value={reduceMotion}
        options={[
          { value: "device", label: t`Follow the device` },
          { value: "always", label: t`Always on` },
        ]}
        onChange={(value) => change({ reduceMotion: value })}
      />
      <Choice
        name={t`ReplayGain`}
        intro={t`Plays music at an even loudness. A change applies from the next Track.`}
        value={replayGain}
        options={[
          { value: "automatic", label: t`Automatic: by album when one plays in order` },
          { value: "album", label: t`Always by album` },
          { value: "track", label: t`Always by Track` },
          { value: "off", label: t`Off` },
        ]}
        onChange={(value) => change({ replayGain: value })}
      />
      <SourceSettings />
      {/* Always there, because a screen reader announces only what changes inside it. */}
      <output className="mt-section block text-body text-muted-foreground">
        {!saved && (
          <Trans>Your settings couldn't be saved. They last until you close Soundfold.</Trans>
        )}
      </output>
    </Page>
  );
}

/** One setting, with every value it can have. */
function Choice<Value extends string>({
  name,
  intro,
  value,
  options,
  onChange,
}: {
  readonly name: string;
  readonly intro?: string;
  readonly value: Value;
  readonly options: ReadonlyArray<{ readonly value: Value; readonly label: string }>;
  readonly onChange: (value: Value) => void;
}) {
  const id = useId();
  return (
    <section className="mt-section">
      <h2 id={id} className="text-heading">
        {name}
      </h2>
      {intro !== undefined && <p className="mt-2 text-body text-muted-foreground">{intro}</p>}
      <RadioGroup<Value>
        aria-labelledby={id}
        className="mt-2"
        value={value}
        onValueChange={(chosen) => onChange(chosen)}
      >
        {options.map((option) => (
          <label key={option.value} className="flex min-h-12 items-center gap-3 text-body">
            <RadioGroupItem value={option.value} />
            {option.label}
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}
