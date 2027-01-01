import { useLingui } from "@lingui/react/macro";
import {
  deviceNameOf,
  MOST_DEVICE_NAME,
  namedAs,
  type Settings,
  skipChoices,
} from "@soundfold/core";
import { spokenClock } from "@soundfold/text";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";

import { ButtonLink } from "../components/button-link.tsx";
import { Select } from "../components/select.tsx";
import { Text } from "../components/text.tsx";
import { SpeedSelect } from "../playback/speed-select.tsx";
import { Screen } from "../shell/screen.tsx";
import { SourceSettings } from "../sources/source-settings.tsx";
import { defaultDeviceName, settings } from "../start-up.ts";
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
      <SpokenSettings change={change} />
      <DeviceName change={change} />
      <SourceSettings />
      {!saved && <NotSaved />}
      <View className="mt-section gap-3">
        <ButtonLink href="/settings/diagnostics" text={t`Diagnostics`} look="secondary" />
        <ButtonLink href="/settings/about" text={t`About`} look="secondary" />
      </View>
    </Screen>
  );
}

function DeviceName({ change }: { readonly change: (setting: Partial<Settings>) => void }) {
  const { t } = useLingui();
  const name = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  const box = useRef<TextInputInstance>(null);
  /** What is typed, until it is done. */
  const [typed, setTyped] = useState<string>();
  const heading = t`Device name`;
  const intro = t`Navidrome and your other devices show who played last by this name. Give each device its own.`;
  // Back only hides the keyboard, and the next one leaves the screen without another word.
  useEffect(() => {
    const listener = Keyboard.addListener("keyboardDidHide", () => box.current?.blur());
    return () => listener.remove();
  }, []);
  const finish = () => {
    if (typed === undefined) return;
    setTyped(undefined);
    change(namedAs(typed, defaultDeviceName));
  };
  return (
    <View className="mt-section">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {heading}
      </Text>
      <Text className="mt-2 text-body text-muted-foreground">{intro}</Text>
      <TextInput
        ref={box}
        testID="device-name"
        accessibilityLabel={heading}
        className="mt-4 min-h-12 rounded-xl border border-input bg-background px-3 py-2 font-sans text-body text-foreground"
        autoCorrect={false}
        maxLength={MOST_DEVICE_NAME}
        returnKeyType="done"
        value={typed ?? name}
        onChangeText={setTyped}
        onBlur={finish}
      />
    </View>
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
  const lengths = skipChoices.map((seconds) => ({ value: seconds, label: spokenClock(seconds) }));
  return (
    <View className="mt-section">
      <Text accessibilityRole="header" className="text-heading text-foreground">
        {name}
      </Text>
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
    </View>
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
