import { useLingui } from "@lingui/react/macro";
import { clockText, spokenPosition } from "@soundfold/text";
import { useRef, useState } from "react";
import { type GestureResponderEvent, View } from "react-native";

import { Text } from "../components/text.tsx";
import { useCommand } from "../use-command.ts";
import { PlayedShape } from "./played-shape.tsx";
import { useCore, useCurrentBook, useListening } from "./use-player.ts";

const STEP_SECONDS = 10;
/** How far a finger goes sideways, in dp, before it is seeking. Android scrolls after 8. */
const SIDEWAYS = 4;
/** How far the Track plays before a screen reader is told where it is now. */
const SAY_AGAIN_SECONDS = 30;

/**
 * What a screen reader says of the Place. TalkBack could read each change out loud while the slider has
 * its focus, so this holds still while the Track plays, and follows a seek or a pause at once.
 */
export function useSpokenPosition(seconds: number, total: number, isMoving: boolean) {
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
  const item = useListening(({ player }) => player.item);
  const total = item?.durationSeconds ?? 0;
  const position = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const book = useCurrentBook();
  const isLimited = useListening(({ player }) => player.seekingLimited) ?? false;
  const [width, setWidth] = useState(0);
  /** Where the listener is taking it, until the player is there. */
  const [target, setTarget] = useState<number>();
  /** Where the line starts on the screen. */
  const start = useRef(0);
  /** Where the finger came down. */
  const touched = useRef({ x: 0, y: 0 });

  const shown = Math.min(target ?? position, total);
  const spoken = useSpokenPosition(shown, total, isMoving && target === undefined);
  const played = total > 0 ? (shown / total) * width : 0;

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
        onTouchStart={(event) => {
          const { pageX, pageY, locationX } = event.nativeEvent;
          start.current = pageX - locationX;
          touched.current = { x: pageX, y: pageY };
          setTarget(placeOf(event));
        }}
        onTouchMove={(event) => setTarget(placeOf(event))}
        onTouchEnd={(event) => seek(placeOf(event))}
        // Android took the finger, to scroll the player or to close it.
        onTouchCancel={() => setTarget(undefined)}
        // Once the finger went sideways, Android can't take it any more, wherever it goes.
        onMoveShouldSetResponder={({ nativeEvent: { pageX, pageY } }) => {
          const sideways = Math.abs(pageX - touched.current.x);
          return sideways > SIDEWAYS && sideways > Math.abs(pageY - touched.current.y);
        }}
        onResponderTerminationRequest={() => false}
        onResponderGrant={() => true}
        onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
      >
        <View className="h-6">
          <PlayedShape
            medium={item?.medium ?? "music"}
            chapters={book?.chapters ?? []}
            durationSeconds={total}
            positionSeconds={shown}
            width={width}
            playing={isMoving}
          />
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
