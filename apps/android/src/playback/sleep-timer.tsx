import { useLingui } from "@lingui/react/macro";
import {
  sleepMinutesAllowed,
  sleepSecondsLeft,
  sleepTimerEnd,
  sleepTimerMinutes,
  type SleepTimerChoice,
} from "@soundfold/core";
import { backdrop, basePalette, colorVariables } from "@soundfold/design";
import { clockText, sleepEndText, sleepMinutesText, sleepRemainingText } from "@soundfold/text";
import * as Result from "effect/Result";
import { useState } from "react";
import { Modal, Pressable, ScrollView, TextInput, View } from "react-native";
import { ScopedVariables } from "uniwind";

import { Text } from "../components/text.tsx";
import { useTheme } from "../settings/use-theme.ts";
import { useCommand } from "../use-command.ts";
import { useCore, useListening } from "./use-player.ts";

export function SleepTimerButton() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const [failed, setFailed] = useState(false);
  const end = useListening(({ book, player }) => sleepTimerEnd(book, player));
  const left = useListening(sleepSecondsLeft);
  if (!core) return null;

  const close = () => setOpen(false);
  const choose = async (choice: SleepTimerChoice) => {
    const result = await run(core.commands.player.setSleepTimer(choice));
    if (Result.isSuccess(result)) close();
    else setFailed(true);
  };
  const name = t`Sleep timer`;
  const remaining = left === undefined ? undefined : sleepRemainingText(left);
  const minutes = Number(custom);
  const valid = sleepMinutesAllowed(minutes);
  const invalid = custom !== "" && !valid;
  const submit = () => {
    if (valid) void choose(minutes);
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={remaining === undefined ? name : t`${name}, ${remaining}`}
        accessibilityState={{ expanded: open }}
        className={`min-h-12 flex-row flex-wrap items-center justify-center gap-2 rounded-full px-4 py-2 active:bg-secondary ${left === undefined ? "" : "bg-secondary"}`}
        onPress={() => {
          setCustom("");
          setFailed(false);
          setOpen(true);
        }}
      >
        <Text className="text-body text-foreground">{name}</Text>
        {left !== undefined && (
          <Text className="text-body text-foreground tabular-nums">{clockText(left)}</Text>
        )}
      </Pressable>
      {open && (
        <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
          <ScopedVariables variables={colorVariables(basePalette[theme])}>
            <View className="flex-1 justify-end pt-safe-offset-6">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t`Close the menu`}
                className="absolute inset-0"
                style={{ backgroundColor: backdrop }}
                onPress={close}
              />
              <View className="shrink rounded-t-3xl border border-b-0 border-border bg-card">
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  contentContainerClassName="gap-2 px-gutter pt-6 pb-safe-offset-4"
                >
                  <Text accessibilityRole="header" className="text-title text-foreground">
                    {name}
                  </Text>
                  <View className="mt-2 flex-row flex-wrap gap-2">
                    {sleepTimerMinutes.map((preset) => (
                      <TimerAction
                        key={preset}
                        name={sleepMinutesText(preset)}
                        action={() => void choose(preset)}
                      />
                    ))}
                    {end && (
                      <TimerAction name={sleepEndText(end)} action={() => void choose(end)} />
                    )}
                  </View>
                  <Text className="mt-2 text-body text-foreground">{t`Custom time in minutes`}</Text>
                  <TextInput
                    accessibilityLabel={t`Custom time in minutes`}
                    accessibilityHint={
                      invalid ? t`Enter a positive whole number of minutes.` : undefined
                    }
                    keyboardType="number-pad"
                    value={custom}
                    onChangeText={setCustom}
                    onSubmitEditing={submit}
                    className={`min-h-12 rounded-xl border bg-background px-3 py-2 font-sans text-body text-foreground ${invalid ? "border-destructive" : "border-input"}`}
                  />
                  {invalid && (
                    <Text className="text-body text-destructive">
                      {t`Enter a positive whole number of minutes.`}
                    </Text>
                  )}
                  {failed && (
                    <Text accessibilityLiveRegion="polite" className="text-body text-destructive">
                      {t`The sleep timer could not be changed.`}
                    </Text>
                  )}
                  <View className="mt-2 flex-row flex-wrap justify-between gap-2">
                    <TimerAction name={t`Off`} action={() => void choose("off")} />
                    <TimerAction name={t`Set timer`} action={submit} disabled={!valid} main />
                  </View>
                </ScrollView>
              </View>
            </View>
          </ScopedVariables>
        </Modal>
      )}
    </>
  );
}

function TimerAction({
  name,
  action,
  main = false,
  disabled = false,
}: {
  readonly name: string;
  readonly action: () => void;
  readonly main?: boolean;
  readonly disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={action}
      className={`min-h-12 justify-center rounded-full px-4 py-2 ${main ? "bg-primary" : "bg-secondary"} ${disabled ? "opacity-50" : "active:opacity-80"}`}
    >
      <Text className={`text-body ${main ? "text-primary-foreground" : "text-foreground"}`}>
        {name}
      </Text>
    </Pressable>
  );
}
