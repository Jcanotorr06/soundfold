import { useLingui } from "@lingui/react/macro";
import {
  coversOf,
  currentItem,
  isPlaying,
  type ListeningLine,
  listeningLine,
  parkedLine,
} from "@soundfold/core";
import {
  chapterText,
  dismissedText,
  dismissText,
  positionText,
  resumeText,
  spokenPosition,
} from "@soundfold/text";
import { spacing } from "@soundfold/design";
import * as Result from "effect/Result";
import { useRouter } from "expo-router";
import { type ComponentProps, useState } from "react";
import { AccessibilityInfo, Pressable, useWindowDimensions, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Text } from "../components/text.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { ResumeButton, useParked } from "../playback/parked-covers.tsx";
import { PlayedShape } from "../playback/played-shape.tsx";
import { useSpokenPosition } from "../playback/progress-line.tsx";
import { useCore, useListening } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";

/** Whether this many dp of words, as wide as the text is large, fit beside the rest. If not, they go below. */
function useIsBeside(wordsWidth: number, restWidth: number) {
  const { width, fontScale } = useWindowDimensions();
  return width - 2 * spacing.gutter - restWidth >= wordsWidth * fontScale;
}

/** The three lines of Home: what is current, the biggest, and what is Parked. */
export function ListeningLines() {
  const item = useListening(currentItem);
  return (
    <View className="gap-8">
      {item && <CurrentLine item={item} />}
      {useParked().map((parked) => (
        <ParkedLine key={parked.medium} line={parkedLine(parked)} />
      ))}
    </View>
  );
}

function CurrentLine({ item }: { readonly item: Parameters<typeof listeningLine>[0] }) {
  const { t } = useLingui();
  const router = useRouter();
  const run = useCommand();
  const core = useCore();
  const isBeside = useIsBeside(128, 144);
  const positionSeconds = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const playing = useListening(isPlaying) ?? false;
  const line = listeningLine(item, positionSeconds);
  const spoken = useSpokenPosition(positionSeconds, line.durationSeconds, isMoving);
  if (!core) return null;
  const { play, pause } = core.commands.player;
  return (
    <View>
      <View className={`gap-4 ${isBeside ? "flex-row" : ""}`}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Open the player`}
          className="w-32 active:opacity-80"
          onPress={() => router.push("/player")}
        >
          <LibraryCover coverId={line.coverId} library={coversOf(line.medium)} />
        </Pressable>
        <View className={`items-start gap-3 ${isBeside ? "flex-1" : ""}`}>
          <LineText line={line} titleClassName="text-2xl" spoken={spoken} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playing ? t`Pause` : resumeText(line.title)}
            className="size-14 items-center justify-center rounded-full bg-primary active:opacity-80"
            onPress={() => void run(playing ? pause : play)}
          >
            <Icon name={playing ? "pauseFill" : "playFill"} color="--primary-foreground" />
          </Pressable>
        </View>
      </View>
      <LineShape {...line} playing={isMoving} />
    </View>
  );
}

function ParkedLine({ line }: { readonly line: ListeningLine }) {
  const run = useCommand();
  const core = useCore();
  const isBeside = useIsBeside(136, 140);
  const { medium, title, by, coverId, positionSeconds, durationSeconds } = line;
  const spoken = spokenPosition(positionSeconds, durationSeconds);
  async function dismiss() {
    if (!core) return;
    const result = await run(core.commands.player.dismiss(medium));
    if (Result.isSuccess(result) && result.success)
      AccessibilityInfo.announceForAccessibility(dismissedText(title));
  }
  return (
    <View>
      <View className="flex-row items-center gap-1">
        {/* The whole line resumes it, apart from the button that Dismisses it. */}
        <ResumeButton
          medium={medium}
          title={title}
          accessibilityValue={{ text: [by, chapterOf(line), spoken].filter(Boolean).join(", ") }}
          className={`flex-1 gap-4 ${isBeside ? "flex-row items-center" : ""}`}
        >
          <View className="w-18">
            <LibraryCover coverId={coverId} library={coversOf(medium)} />
          </View>
          <View className={`flex-row items-center gap-2 ${isBeside ? "flex-1" : ""}`}>
            <View className="flex-1">
              <LineText line={line} titleClassName="text-title" spoken={spoken} />
            </View>
            <View className="size-12 items-center justify-center rounded-full bg-secondary">
              <Icon name="playFill" />
            </View>
          </View>
        </ResumeButton>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={dismissText(title)}
          className="size-12 items-center justify-center rounded-full active:bg-secondary"
          onPress={() => void dismiss()}
        >
          <Icon name="x" />
        </Pressable>
      </View>
      <LineShape {...line} />
    </View>
  );
}

function chapterOf({ chapters, chapter }: ListeningLine) {
  const current = chapters[chapter];
  return current && chapterText(current.title, chapter + 1);
}

function LineText({
  line,
  titleClassName,
  spoken,
}: {
  readonly line: ListeningLine;
  readonly titleClassName: string;
  /** What a screen reader says for the Place. */
  readonly spoken: string;
}) {
  const { title, by, positionSeconds, durationSeconds } = line;
  const chapter = chapterOf(line);
  return (
    <View>
      <Text accessibilityRole="header" className={`text-foreground ${titleClassName}`}>
        {title}
      </Text>
      {by !== "" && <Text className="text-body text-muted-foreground">{by}</Text>}
      {chapter !== undefined && (
        <Text className="text-caption text-muted-foreground">{chapter}</Text>
      )}
      <Text accessibilityLabel={spoken} className="text-caption text-muted-foreground tabular-nums">
        {positionText(positionSeconds, durationSeconds)}
      </Text>
    </View>
  );
}

/** As wide as the line. The words beside the cover say the same. */
function LineShape(line: Omit<ComponentProps<typeof PlayedShape>, "width">) {
  const [width, setWidth] = useState(0);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      className="mt-2"
      onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
    >
      <PlayedShape {...line} width={width} />
    </View>
  );
}
