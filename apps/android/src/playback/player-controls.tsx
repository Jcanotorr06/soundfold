import { useLingui } from "@lingui/react/macro";
import { currentSpoken, defaultSkips, isLastTrack, isPlaying } from "@soundfold/core";
import { skipText } from "@soundfold/text";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { useCommand } from "../use-command.ts";
import { useParked } from "./parked-covers.tsx";
import { SkipIcon } from "./skip-icon.tsx";
import { useCore, useListening } from "./use-player.ts";

/**
 * Previous, play or pause, and next. A Book and an Episode have back and forward instead. The collapsed player has smaller
 * buttons, and not the first one. With two Mediums Parked, it doesn't have the last one either.
 */
export function PlayerControls({ collapsed = false }: { readonly collapsed?: boolean }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const playing = useListening(isPlaying);
  const isLast = useListening(isLastTrack) ?? true;
  const isSpoken = useListening((state) => currentSpoken(state) !== undefined);
  const { backSeconds, forwardSeconds } =
    useListening(({ player }) => player.item?.skips) ?? defaultSkips;
  const isCrowded = useParked().length > 1;
  if (!core) return null;
  const { play, pause, previous, next } = core.commands.player;
  const large = !collapsed;
  // With two Mediums Parked, the title needs its room.
  const hasNext = large || !isCrowded;
  return (
    <View className={`flex-row flex-wrap items-center justify-center ${large ? "gap-6" : ""}`}>
      {!collapsed && (
        <ControlButton
          name={isSpoken ? skipText("back", backSeconds) : t`Previous`}
          large
          onPress={() => void run(previous)}
        >
          {isSpoken ? (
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
      {hasNext && (
        <ControlButton
          name={isSpoken ? skipText("forward", forwardSeconds) : t`Next`}
          large={large}
          disabled={!isSpoken && isLast}
          onPress={() => void run(next)}
        >
          {isSpoken ? (
            <SkipIcon name="arrowClockwise" seconds={forwardSeconds} />
          ) : (
            <Icon name="skipForwardFill" />
          )}
        </ControlButton>
      )}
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
