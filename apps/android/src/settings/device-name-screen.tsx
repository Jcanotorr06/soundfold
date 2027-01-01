import { useLingui } from "@lingui/react/macro";
import { deviceNameOf, MOST_DEVICE_NAME, namedAs } from "@soundfold/core";
import { useEffect, useRef, useState } from "react";
import { Keyboard, TextInput, type TextInputInstance } from "react-native";

import { Text } from "../components/text.tsx";
import { defaultDeviceName } from "../start-up.ts";
import { SettingsFrame } from "./settings-parts.tsx";
import { useChange } from "./use-change.ts";
import { useSetting } from "./use-setting.ts";

export function DeviceNameScreen() {
  const { t } = useLingui();
  const change = useChange();
  const name = useSetting((state) => deviceNameOf(state, defaultDeviceName));
  const box = useRef<TextInputInstance>(null);
  /** What is typed, until it is done. */
  const [typed, setTyped] = useState<string>();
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
    <SettingsFrame name={t`Device name`}>
      <Text className="mt-section text-body text-foreground">
        {t`Navidrome and your other devices show who played last by this name. Give each device its own.`}
      </Text>
      <TextInput
        ref={box}
        testID="device-name"
        accessibilityLabel={t`Device name`}
        className="mt-5 min-h-12 rounded-xl border border-input bg-background px-3 py-2 font-sans text-body text-foreground"
        autoCorrect={false}
        maxLength={MOST_DEVICE_NAME}
        returnKeyType="done"
        value={typed ?? name}
        onChangeText={setTyped}
        onBlur={finish}
      />
    </SettingsFrame>
  );
}
