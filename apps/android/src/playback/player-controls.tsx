import { useLingui } from "@lingui/react/macro";
import { currentSpoken, defaultSkips, hasFailed, isLastTrack, willPause } from "@soundfold/core";
import { skipText } from "@soundfold/text";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { useCommand } from "../use-command.ts";
import { useParked } from "./parked-covers.tsx";
import { PlayPauseIcon } from "./play-pause-icon.tsx";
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
  const playing = useListening(willPause);
  const failed = useListening(hasFailed);
  const isChecking = useListening((state) => state.isChecking) ?? false;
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
        name={playing ? t`Pause` : failed ? t`Try again` : t`Play`}
        large={large}
        main
        busy={isChecking}
        onPress={() => void run(playing ? pause : play)}
      >
        <PlayPauseIcon size={large ? 24 : 20} />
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
            <Icon name="skipForwardFill" size={large ? 24 : 22} />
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
  busy = false,
  onPress,
  children,
}: {
  readonly name: string;
  readonly large: boolean;
  readonly main?: boolean;
  readonly disabled?: boolean;
  readonly busy?: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  // The collapsed player draws the circle smaller than what responds to a tap.
  const isInset = main && !large;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      className={`items-center justify-center rounded-full ${large ? "size-16" : "size-12"} ${main ? "active:opacity-80" : "active:bg-secondary"} ${main && large ? "bg-primary" : ""} ${disabled ? "opacity-50" : ""}`}
      onPress={onPress}
    >
      {isInset ? (
        <View className="size-10 items-center justify-center rounded-full bg-primary">
          {children}
        </View>
      ) : (
        children
      )}
    </Pressable>
  );
}
