import { useLingui } from "@lingui/react/macro";
import { skipChoices } from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import type { ReactNode } from "react";
import { View } from "react-native";

import { Select } from "../components/select.tsx";
import { Text } from "../components/text.tsx";
import { SpeedSelect } from "../playback/speed-select.tsx";
import { Choice, Ruled, SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

export function MusicSettingsScreen() {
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

export function BookSettingsScreen() {
  const { t } = useLingui();
  const change = useChange();
  return (
    <SpeechScreen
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

export function ShowSettingsScreen() {
  const { t } = useLingui();
  const change = useChange();
  return (
    <SpeechScreen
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
function SpeechScreen({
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
  const lengths = skipChoices.map((seconds) => ({ value: seconds, label: spokenClock(seconds) }));
  return (
    <SettingsFrame name={name}>
      <View className="mt-6">
        <Ruled>
          <Row name={t`Speed`} intro={speedIntro}>
            <SpeedSelect value={speed} onChange={onSpeed} />
          </Row>
          <Row name={t`Skip back`}>
            <Select name={t`Skip back`} value={backSeconds} options={lengths} onChange={onBack} />
          </Row>
          <Row name={t`Skip forward`}>
            <Select
              name={t`Skip forward`}
              value={forwardSeconds}
              options={lengths}
              onChange={onForward}
            />
          </Row>
        </Ruled>
      </View>
    </SettingsFrame>
  );
}

/** A setting on one line. Its button says the name too, so TalkBack skips this one. */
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
    <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
      <View className="min-w-40 shrink grow basis-0">
        <Text importantForAccessibility="no" className="text-body text-foreground">
          {name}
        </Text>
        {intro !== undefined && <Text className="text-caption text-muted-foreground">{intro}</Text>}
      </View>
      {children}
    </View>
  );
}
