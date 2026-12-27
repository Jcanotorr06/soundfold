import { useLingui } from "@lingui/react/macro";
import { isLastTrack, isPlaying } from "@soundfold/core";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useCommand } from "../use-command.ts";
import { NextIcon, PauseIcon, PlayIcon, PreviousIcon } from "./player-icons.tsx";
import { useCore, useListening } from "./use-player.ts";

/** Previous, play or pause, and next. */
export function PlayerControls({ large = false }: { readonly large?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack) ?? true;
  if (!core) return null;
  const { play, pause, skip } = core.commands.player;
  return (
    <View className={`flex-row flex-wrap items-center justify-center ${large ? "gap-6" : "gap-1"}`}>
      <ControlButton name={t`Previous`} large={large} onPress={() => void run(skip(-1))}>
        <PreviousIcon />
      </ControlButton>
      <ControlButton
        name={playing ? t`Pause` : t`Play`}
        large={large}
        main
        onPress={() => void run(playing ? pause : play)}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </ControlButton>
      <ControlButton
        name={t`Next`}
        large={large}
        disabled={isLast}
        onPress={() => void run(skip(1))}
      >
        <NextIcon />
      </ControlButton>
    </View>
  );
}

function ControlButton({
  name,
  large,
  main = false,
  disabled = false,
  onPress,
  children,
}: {
  readonly name: string;
  readonly large: boolean;
  readonly main?: boolean;
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      className={`items-center justify-center rounded-full ${large ? "size-16" : "size-12"} ${main ? "bg-primary active:opacity-80" : "active:bg-secondary"} ${disabled ? "opacity-50" : ""}`}
      onPress={onPress}
    >
      {children}
    </Pressable>
  );
}
