import { Trans, useLingui } from "@lingui/react/macro";
import { type Settings, skipChoices } from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import { type ReactNode, useId } from "react";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group.tsx";

import { SpeedSelect } from "../player/speed-select.tsx";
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
      <BookSettings change={change} />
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

function BookSettings({ change }: { readonly change: (setting: Partial<Settings>) => void }) {
  const { t } = useLingui();
  const speed = useSetting((state) => state.bookSpeed);
  const backSeconds = useSetting((state) => state.bookBackSeconds);
  const forwardSeconds = useSetting((state) => state.bookForwardSeconds);
  const goesBack = useSetting((state) => state.goBackOnResume);
  return (
    <>
      <section className="mt-section">
        <h2 className="text-heading">
          <Trans>Books</Trans>
        </h2>
        <Row name={t`Speed`} intro={t`For each Book that you haven't given a speed of its own.`}>
          <SpeedSelect
            name={t`Speed`}
            value={speed}
            onChange={(bookSpeed) => change({ bookSpeed })}
          />
        </Row>
        <Row name={t`Skip back`}>
          <SkipSelect
            name={t`Skip back`}
            value={backSeconds}
            onChange={(bookBackSeconds) => change({ bookBackSeconds })}
          />
        </Row>
        <Row name={t`Skip forward`}>
          <SkipSelect
            name={t`Skip forward`}
            value={forwardSeconds}
            onChange={(bookForwardSeconds) => change({ bookForwardSeconds })}
          />
        </Row>
      </section>
      <Choice
        name={t`Resuming a Book`}
        intro={t`Going back a little helps you pick up the story: 10 seconds after a minute away, and 30 after an hour.`}
        value={goesBack ? "back" : "exact"}
        options={[
          { value: "back", label: t`Go back a little` },
          { value: "exact", label: t`Continue exactly where you stopped` },
        ]}
        onChange={(value) => change({ goBackOnResume: value === "back" })}
      />
    </>
  );
}

/** A setting on one line. What is in it has the name too, so a screen reader skips this one. */
function Row({
  name,
  intro,
  children,
}: {
  readonly name: string;
  readonly intro?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="min-w-0 grow basis-60">
        <p aria-hidden className="text-body">
          {name}
        </p>
        {intro !== undefined && <p className="text-caption text-muted-foreground">{intro}</p>}
      </div>
      {children}
    </div>
  );
}

function SkipSelect({
  name,
  value,
  onChange,
}: {
  readonly name: string;
  readonly value: number;
  readonly onChange: (seconds: number) => void;
}) {
  return (
    <NativeSelect
      aria-label={name}
      value={value}
      onChange={({ target }) => onChange(Number(target.value))}
    >
      {skipChoices.map((seconds) => (
        <NativeSelectOption key={seconds} value={seconds}>
          {spokenClock(seconds)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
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
