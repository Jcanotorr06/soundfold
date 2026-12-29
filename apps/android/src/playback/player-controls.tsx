import { useLingui } from "@lingui/react/macro";
import { defaultSkips, isLastTrack, isPlaying } from "@soundfold/core";
import { skipText } from "@soundfold/text";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { useCommand } from "../use-command.ts";
import { SkipIcon } from "./skip-icon.tsx";
import { useCore, useCurrentBook, useListening } from "./use-player.ts";

/**
 * Previous, play or pause, and next. A Book has back and forward instead. The collapsed player has smaller
 * buttons, and not the first one.
 */
export function PlayerControls({ collapsed = false }: { readonly collapsed?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack) ?? true;
  const isBook = useCurrentBook() !== undefined;
  const { backSeconds, forwardSeconds } =
    useListening(({ player }) => player.item?.skips) ?? defaultSkips;
  if (!core) return null;
  const { play, pause, skip, jump } = core.commands.player;
  const large = !collapsed;
  return (
    <View className={`flex-row flex-wrap items-center justify-center ${large ? "gap-6" : ""}`}>
      {!collapsed && (
        <ControlButton
          name={isBook ? skipText("back", backSeconds) : t`Previous`}
          large
          onPress={() => void run(isBook ? jump(-backSeconds) : skip(-1))}
        >
          {isBook ? (
            <SkipIcon name="arrowCounterClockwise" seconds={backSeconds} />
          ) : (
            <Icon name="skipBackFill" />
          )}
        </ControlButton>
      )}
      <ControlButton
        name={playing ? t`Pause` : t`Play`}
        large={large}
        main
        onPress={() => void run(playing ? pause : play)}
      >
        <Icon name={playing ? "pauseFill" : "playFill"} color="--primary-foreground" />
      </ControlButton>
      <ControlButton
        name={isBook ? skipText("forward", forwardSeconds) : t`Next`}
        large={large}
        disabled={!isBook && isLast}
        onPress={() => void run(isBook ? jump(forwardSeconds) : skip(1))}
      >
        {isBook ? (
          <SkipIcon name="arrowClockwise" seconds={forwardSeconds} />
        ) : (
          <Icon name="skipForwardFill" />
        )}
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
