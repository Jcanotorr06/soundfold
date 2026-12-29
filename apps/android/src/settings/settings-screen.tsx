import { useLingui } from "@lingui/react/macro";
import { type Settings, skipChoices } from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import { type ReactNode, useEffect } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";

import { Select } from "../components/select.tsx";
import { Text } from "../components/text.tsx";
import { SpeedSelect } from "../playback/speed-select.tsx";
import { Screen } from "../shell/screen.tsx";
import { SourceSettings } from "../sources/source-settings.tsx";
import { settings } from "../start-up.ts";
import { useCommand } from "../use-command.ts";
import { useSetting } from "./use-setting.ts";

export function SettingsScreen() {
  const { t } = useLingui();
  const run = useCommand();
  const theme = useSetting((state) => state.theme);
  const reduceMotion = useSetting((state) => state.reduceMotion);
  const replayGain = useSetting((state) => state.replayGain);
  const saved = useSetting((state) => state.saved);
  // It takes effect even when it can't be saved, and the screen then says so.
  const change = (setting: Partial<Settings>) => void run(settings.change(setting));
  return (
    <Screen heading={t`Settings`}>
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
      {!saved && <NotSaved />}
    </Screen>
  );
}

function BookSettings({ change }: { readonly change: (setting: Partial<Settings>) => void }) {
  const { t } = useLingui();
  const speed = useSetting((state) => state.bookSpeed);
  const backSeconds = useSetting((state) => state.bookBackSeconds);
  const forwardSeconds = useSetting((state) => state.bookForwardSeconds);
  const goesBack = useSetting((state) => state.goBackOnResume);
  const lengths = skipChoices.map((seconds) => ({ value: seconds, label: spokenClock(seconds) }));
  return (
    <>
      <View className="mt-section">
        <Text accessibilityRole="header" className="text-heading text-foreground">
          {t`Books`}
        </Text>
        <Row name={t`Speed`} intro={t`For each Book that you haven't given a speed of its own.`}>
          <SpeedSelect value={speed} onChange={(bookSpeed) => change({ bookSpeed })} />
        </Row>
        <Row name={t`Skip back`}>
          <Select
            name={t`Skip back`}
            value={backSeconds}
            options={lengths}
            onChange={(bookBackSeconds) => change({ bookBackSeconds })}
          />
        </Row>
        <Row name={t`Skip forward`}>
          <Select
            name={t`Skip forward`}
            value={forwardSeconds}
            options={lengths}
            onChange={(bookForwardSeconds) => change({ bookForwardSeconds })}
          />
        </Row>
      </View>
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
    <View className="mt-4 flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2">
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

function NotSaved() {
  const { t } = useLingui();
  const message = t`Your settings couldn't be saved. They last until you close Soundfold.`;
  // TalkBack stays silent when a live region appears together with its text, so this says it instead.
  useEffect(() => AccessibilityInfo.announceForAccessibility(message), [message]);
  return <Text className="mt-section text-body text-muted-foreground">{message}</Text>;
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
  return (
    <View className="mt-section">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {name}
      </Text>
      {intro !== undefined && <Text className="mt-2 text-body text-muted-foreground">{intro}</Text>}
      <View accessibilityRole="radiogroup" accessibilityLabel={name} className="mt-2">
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked }}
              className="min-h-12 flex-row items-center gap-3 py-2 active:opacity-80"
              onPress={() => onChange(option.value)}
            >
              <View
                className={`size-6 items-center justify-center rounded-full border-2 ${checked ? "border-primary" : "border-input"}`}
              >
                {checked && <View className="size-3 rounded-full bg-primary" />}
              </View>
              <Text className="shrink text-body text-foreground">{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
