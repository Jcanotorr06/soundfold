import { useLingui } from "@lingui/react/macro";
import { skipChoices } from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import type { ReactNode } from "react";

import { NativeSelect, NativeSelectOption } from "#components/ui/native-select.tsx";

import { SpeedSelect } from "../player/speed-select.tsx";
import { Choice, SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

export function MusicSettingsPage() {
  const { t } = useLingui();
  const change = useChange();
  const replayGain = useSetting((state) => state.replayGain);
  return (
    <SettingsFrame name={t`Music`}>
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
    </SettingsFrame>
  );
}

export function BookSettingsPage() {
  const { t } = useLingui();
  const change = useChange();
  return (
    <SpeechPage
      name={t`Books`}
      speedIntro={t`For each Book that you haven't given a speed of its own.`}
      speed={useSetting((state) => state.bookSpeed)}
      backSeconds={useSetting((state) => state.bookBackSeconds)}
      forwardSeconds={useSetting((state) => state.bookForwardSeconds)}
      onSpeed={(speed) => change({ bookSpeed: speed })}
      onBack={(seconds) => change({ bookBackSeconds: seconds })}
      onForward={(seconds) => change({ bookForwardSeconds: seconds })}
    />
  );
}

export function ShowSettingsPage() {
  const { t } = useLingui();
  const change = useChange();
  return (
    <SpeechPage
      name={t`Shows`}
      speedIntro={t`For each Show that you haven't given a speed of its own.`}
      speed={useSetting((state) => state.showSpeed)}
      backSeconds={useSetting((state) => state.showBackSeconds)}
      forwardSeconds={useSetting((state) => state.showForwardSeconds)}
      onSpeed={(speed) => change({ showSpeed: speed })}
      onBack={(seconds) => change({ showBackSeconds: seconds })}
      onForward={(seconds) => change({ showForwardSeconds: seconds })}
    />
  );
}

/** How fast a Medium with speech plays, and how far its buttons skip. */
function SpeechPage({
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
  return (
    <SettingsFrame name={name}>
      <div className="mt-6 divide-y divide-border">
        <Row name={t`Speed`} intro={speedIntro}>
          <SpeedSelect name={t`Speed`} value={speed} onChange={onSpeed} />
        </Row>
        <Row name={t`Skip back`}>
          <SkipSelect name={t`Skip back`} value={backSeconds} onChange={onBack} />
        </Row>
        <Row name={t`Skip forward`}>
          <SkipSelect name={t`Skip forward`} value={forwardSeconds} onChange={onForward} />
        </Row>
      </div>
    </SettingsFrame>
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
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4">
      <div className="min-w-0 grow basis-40">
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
