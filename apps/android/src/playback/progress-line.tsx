import { useLingui } from "@lingui/react/macro";
import { clockText, spokenPosition } from "@soundfold/text";
import { useIsFocused } from "expo-router";
import { useRef, useState } from "react";
import { type GestureResponderEvent, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { Text } from "../components/text.tsx";
import { useMotion } from "../device-settings.ts";
import { useCommand } from "../use-command.ts";
import { Arches } from "./arches.tsx";
import { Swells } from "./swells.tsx";
import { useCore, useCurrentBook, useCurrentEpisode, useListening } from "./use-player.ts";
import { useWave, Wave } from "./wave.tsx";

const STEP_SECONDS = 10;
/** How far the Track plays before a screen reader is told where it is now. */
const SAY_AGAIN_SECONDS = 30;

/**
 * What a screen reader says of the Place. TalkBack could read each change out loud while the slider has
 * its focus, so this holds still while the Track plays, and follows a seek or a pause at once.
 */
function useSpokenPosition(seconds: number, total: number, isMoving: boolean) {
  const now = { seconds, total };
  const [said, setSaid] = useState(now);
  const moved = seconds - said.seconds;
  const isOld = isMoving ? moved < 0 || moved >= SAY_AGAIN_SECONDS : moved !== 0;
  if (total !== said.total || isOld) setSaid(now);
  return spokenPosition(said.seconds, said.total);
}

/** Where the Track, the Book or the Episode is, as a line in its shape. It is a slider to seek with. */
export function ProgressLine() {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const total = useListening(({ player }) => player.item?.durationSeconds) ?? 0;
  const position = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const book = useCurrentBook();
  const isEpisode = useCurrentEpisode() !== undefined;
  const isLimited = useListening(({ player }) => player.seekingLimited) ?? false;
  const wave = useWave(isMoving && !book && !isEpisode, useMotion(), useIsFocused());
  const [primary, input] = useCSSVariable(["--primary", "--input"]).map(String);
  const [width, setWidth] = useState(0);
  /** Where the listener is taking it, until the player is there. */
  const [target, setTarget] = useState<number>();
  /** Where the line starts on the screen. */
  const start = useRef(0);

  const shown = Math.min(target ?? position, total);
  const spoken = useSpokenPosition(shown, total, isMoving && target === undefined);
  const played = total > 0 ? (shown / total) * width : 0;

  const shape = (color: string | undefined, thickness: 2 | 4) =>
    book ? (
      <Arches
        chapters={book.chapters}
        total={total}
        width={width}
        color={color ?? ""}
        thickness={thickness}
      />
    ) : isEpisode ? (
      <Swells width={width} color={color ?? ""} thickness={thickness} />
    ) : (
      <Wave width={width} color={color ?? ""} thickness={thickness} wave={wave} />
    );

  function seek(seconds: number) {
    if (!core) return;
    setTarget(seconds);
    void run(core.commands.player.seek(seconds)).then(() =>
      setTarget((latest) => (latest === seconds ? undefined : latest)),
    );
  }
  const placeOf = ({ nativeEvent: { pageX } }: GestureResponderEvent) =>
    width > 0 ? Math.min(1, Math.max(0, (pageX - start.current) / width)) * total : 0;

  return (
    <View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t`Position`}
        accessibilityValue={{ text: spoken }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          const step = actionName === "increment" ? STEP_SECONDS : -STEP_SECONDS;
          seek(Math.min(total, Math.max(0, shown + step)));
        }}
        // The touch is always on the line itself, and never on a part of it.
        pointerEvents="box-only"
        className="min-h-12 justify-center"
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(event) => {
          start.current = event.nativeEvent.pageX - event.nativeEvent.locationX;
          setTarget(placeOf(event));
        }}
        onResponderMove={(event) => setTarget(placeOf(event))}
        onResponderRelease={(event) => seek(placeOf(event))}
        onResponderTerminate={() => setTarget(undefined)}
        onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
      >
        <View className="h-6">
          <View className="absolute inset-y-0 end-0 overflow-hidden" style={{ start: played }}>
            <View className="absolute inset-y-0" style={{ start: -played, width }}>
              {shape(input, 2)}
            </View>
          </View>
          <View className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: played }}>
            {shape(primary, 4)}
          </View>
          {/* The Place. */}
          <View
            className="absolute inset-y-0.5 -ms-0.5 w-1 rounded-full bg-foreground"
            style={{ start: played }}
          />
        </View>
      </View>
      {/* The slider says both. */}
      <View importantForAccessibility="no-hide-descendants" className="flex-row justify-between">
        <Text className="text-caption text-muted-foreground tabular-nums">{clockText(shown)}</Text>
        <Text className="text-caption text-muted-foreground tabular-nums">{clockText(total)}</Text>
      </View>
      {isLimited && (
        <Text className="mt-1 text-center text-caption text-muted-foreground">
          {t`Jumps are limited here, and may not land exactly.`}
        </Text>
      )}
    </View>
  );
}
