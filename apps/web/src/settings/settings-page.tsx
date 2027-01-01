import { Trans, useLingui } from "@lingui/react/macro";
import {
  deviceNameOf,
  MOST_DEVICE_NAME,
  namedAs,
  type Settings,
  skipChoices,
} from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";
import { buttonVariants } from "#components/ui/button.tsx";
import { RadioGroup, RadioGroupItem } from "#components/ui/radio-group.tsx";

import { SpeedSelect } from "../player/speed-select.tsx";
import { Page } from "../shell/page.tsx";
import { SourceSettings } from "../sources/source-settings.tsx";
import { defaultDeviceName, settings } from "../start-up.ts";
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
      <SpokenSettings change={change} />
      <DeviceName change={change} />
      <SourceSettings />
      <div className="mt-section flex flex-wrap gap-3">
        <Link to="/settings/diagnostics" className={buttonVariants({ variant: "secondary" })}>
          <Trans>Diagnostics</Trans>
        </Link>
        <Link to="/settings/about" className={buttonVariants({ variant: "secondary" })}>
          <Trans>About</Trans>
        </Link>
      </div>
      {/* Always there, because a screen reader announces only what changes inside it. */}
      <output className="mt-section block text-body text-muted-foreground">
        {!saved && (
          <Trans>Your settings couldn't be saved. They last until you close Soundfold.</Trans>
        )}
      </output>
    </Page>
  );
}

function DeviceName({ change }: { readonly change: (setting: Partial<Settings>) => void }) {
  const [heading, intro] = [useId(), useId()];
  const name = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  /** What is typed, until it is done. */
  const [typed, setTyped] = useState<string>();
  const finish = () => {
    if (typed === undefined) return;
    setTyped(undefined);
    change(namedAs(typed, defaultDeviceName));
  };
  return (
    <section className="mt-section">
      <h2 id={heading} className="text-heading">
        <Trans>Device name</Trans>
      </h2>
      <p id={intro} className="mt-2 text-body text-muted-foreground">
        <Trans>
          Navidrome and your other devices show who played last by this name. Give each device its
          own.
        </Trans>
      </p>
      <input
        aria-labelledby={heading}
        aria-describedby={intro}
        className="mt-4 min-h-12 w-full max-w-md rounded-xl border border-input bg-background px-3 py-2 text-body focus-visible:outline-2 focus-visible:outline-ring"
        autoComplete="off"
        maxLength={MOST_DEVICE_NAME}
        value={typed ?? name}
        onChange={({ target }) => setTyped(target.value)}
        onBlur={finish}
        onKeyDown={({ key }) => {
          if (key === "Enter") finish();
        }}
      />
    </section>
  );
}

function SpokenSettings({ change }: { readonly change: (setting: Partial<Settings>) => void }) {
  const { t } = useLingui();
  const [bookSpeed, bookBack, bookForward] = [
    useSetting((state) => state.bookSpeed),
    useSetting((state) => state.bookBackSeconds),
    useSetting((state) => state.bookForwardSeconds),
  ];
  const [showSpeed, showBack, showForward] = [
    useSetting((state) => state.showSpeed),
    useSetting((state) => state.showBackSeconds),
    useSetting((state) => state.showForwardSeconds),
  ];
  const goesBack = useSetting((state) => state.goBackOnResume);
  return (
    <>
      <HowToPlay
        name={t`Books`}
        speedIntro={t`For each Book that you haven't given a speed of its own.`}
        speed={bookSpeed}
        backSeconds={bookBack}
        forwardSeconds={bookForward}
        onSpeed={(speed) => change({ bookSpeed: speed })}
        onBack={(seconds) => change({ bookBackSeconds: seconds })}
        onForward={(seconds) => change({ bookForwardSeconds: seconds })}
      />
      <HowToPlay
        name={t`Shows`}
        speedIntro={t`For each Show that you haven't given a speed of its own.`}
        speed={showSpeed}
        backSeconds={showBack}
        forwardSeconds={showForward}
        onSpeed={(speed) => change({ showSpeed: speed })}
        onBack={(seconds) => change({ showBackSeconds: seconds })}
        onForward={(seconds) => change({ showForwardSeconds: seconds })}
      />
      <Choice
        name={t`Resuming Books and Episodes`}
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

/** How fast a Medium with speech plays, and how far its buttons skip. */
function HowToPlay({
  name,
  speedIntro,
  speed,
  backSeconds,
  forwardSeconds,
  onSpeed,
  onBack,
  onForward,
}: {
  readonly name: string;
  readonly speedIntro: string;
  readonly speed: number;
  readonly backSeconds: number;
  readonly forwardSeconds: number;
  readonly onSpeed: (speed: number) => void;
  readonly onBack: (seconds: number) => void;
  readonly onForward: (seconds: number) => void;
}) {
  const { t } = useLingui();
  const id = useId();
  return (
    // It has a name, because Books and Shows have controls with the same names.
    <section aria-labelledby={id} className="mt-section">
      <h2 id={id} className="text-heading">
        {name}
      </h2>
      <Row name={t`Speed`} intro={speedIntro}>
        <SpeedSelect name={t`Speed`} value={speed} onChange={onSpeed} />
      </Row>
      <Row name={t`Skip back`}>
        <SkipSelect name={t`Skip back`} value={backSeconds} onChange={onBack} />
      </Row>
      <Row name={t`Skip forward`}>
        <SkipSelect name={t`Skip forward`} value={forwardSeconds} onChange={onForward} />
      </Row>
    </section>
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
