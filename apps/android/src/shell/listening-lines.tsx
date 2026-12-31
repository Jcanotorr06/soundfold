import { useLingui } from "@lingui/react/macro";
import {
  coversOf,
  currentItem,
  hasFailed,
  type ListeningLine,
  listeningLine,
  type Medium,
  type Offer,
  type Parked,
  parkedLine,
  willPause,
} from "@soundfold/core";
import {
  chapterText,
  dismissedText,
  dismissText,
  offerReason,
  offerText,
  positionText,
  resumeText,
  spokenPosition,
} from "@soundfold/text";
import { spacing } from "@soundfold/design";
import * as Result from "effect/Result";
import { useRouter } from "expo-router";
import { type ComponentProps, type ReactNode, useState } from "react";
import { AccessibilityInfo, Pressable, useWindowDimensions, View } from "react-native";

import { Icon } from "../components/icon.tsx";
import { Name, Text } from "../components/text.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { useEndedText, useOffers } from "../playback/offers.tsx";
import { ResumeButton, useParked } from "../playback/parked-covers.tsx";
import { PlayedShape } from "../playback/played-shape.tsx";
import { PlayPauseIcon } from "../playback/play-pause-icon.tsx";
import { useSpokenPosition } from "../playback/progress-line.tsx";
import { useCore, useListening, useStatusText } from "../playback/use-player.ts";
import { useCommand } from "../use-command.ts";

/** Whether this many dp of words, as wide as the text is large, fit beside the rest. If not, they go below. */
function useIsBeside(wordsWidth: number, restWidth: number) {
  const { width, fontScale } = useWindowDimensions();
  return width - 2 * spacing.gutter - restWidth >= wordsWidth * fontScale;
}

/**
 * The three lines of Home: what is current, the biggest, and what is Parked. Once what is current has ended,
 * what to carry on with takes its place.
 */
export function ListeningLines() {
  const item = useListening(currentItem);
  const parked = useParked();
  const offers = useOffers();
  const ended = useEndedText();
  const hasOffers = offers.length > 0;
  const [first, ...others] = offers;
  return (
    <View className="gap-8">
      {hasOffers && (
        <Text accessibilityRole="header" className="-mb-2 text-title text-foreground">
          {ended}
        </Text>
      )}
      {first ? <FirstOffer offer={first} /> : item && <CurrentLine item={item} />}
      {(hasOffers ? others : parked).map((one) => (
        <SmallLine key={one.medium} parked={one} isOffer={hasOffers} />
      ))}
    </View>
  );
}

function CurrentLine({ item }: { readonly item: Parameters<typeof listeningLine>[0] }) {
  const { t } = useLingui();
  const router = useRouter();
  const run = useCommand();
  const core = useCore();
  const positionSeconds = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const playing = useListening(willPause) ?? false;
  const failed = useListening(hasFailed) ?? false;
  const status = useStatusText();
  const isChecking = useListening((state) => state.isChecking) ?? false;
  const about = listeningLine(item, positionSeconds);
  const line = { ...about, by: status ?? about.by };
  const spoken = useSpokenPosition(positionSeconds, line.durationSeconds, isMoving);
  if (!core) return null;
  const { play, pause } = core.commands.player;
  return (
    <View>
      <BigLine
        cover={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t`Open the player`}
            className="w-32 active:opacity-80"
            onPress={() => router.push("/player")}
          >
            <LibraryCover coverId={line.coverId} library={coversOf(line.medium)} />
          </Pressable>
        }
      >
        <LineText line={line} titleClassName="text-2xl" spoken={spoken} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? t`Pause` : failed ? t`Try again` : resumeText(line.title)}
          accessibilityState={{ busy: isChecking }}
          className="size-14 items-center justify-center rounded-full bg-primary active:opacity-80"
          onPress={() => void run(playing ? pause : play)}
        >
          <PlayPauseIcon />
        </Pressable>
      </BigLine>
      <LineShape {...line} playing={isMoving} />
    </View>
  );
}

function FirstOffer({ offer }: { readonly offer: Offer }) {
  const line = parkedLine(offer);
  const { medium, title, coverId, positionSeconds, durationSeconds } = line;
  const spoken = spokenPosition(positionSeconds, durationSeconds);
  return (
    <View>
      {/* The whole line goes on with it. */}
      <ResumeButton
        medium={medium}
        label={offerText(title, offer)}
        accessibilityValue={{ text: spokenLine(line, spoken, offer) }}
      >
        <BigLine
          cover={
            <View className="w-32">
              <LibraryCover coverId={coverId} library={coversOf(medium)} />
            </View>
          }
        >
          <LineText line={line} offer={offer} titleClassName="text-2xl" spoken={spoken} />
          <View className="size-14 items-center justify-center rounded-full bg-primary">
            <Icon name="playFill" color="--primary-foreground" />
          </View>
        </BigLine>
      </ResumeButton>
      <LineShape {...line} />
    </View>
  );
}

function BigLine({ cover, children }: { readonly cover: ReactNode; readonly children: ReactNode }) {
  const isBeside = useIsBeside(128, 144);
  return (
    <View className={`gap-4 ${isBeside ? "flex-row" : ""}`}>
      {cover}
      <View className={`items-start gap-3 ${isBeside ? "flex-1" : ""}`}>{children}</View>
    </View>
  );
}

function SmallLine({
  parked,
  isOffer,
}: {
  readonly parked: Parked | Offer;
  /** What is offered can't be Dismissed. */
  readonly isOffer: boolean;
}) {
  const line = parkedLine(parked);
  const isBeside = useIsBeside(136, 140);
  const { medium, title, coverId, positionSeconds, durationSeconds } = line;
  const spoken = spokenPosition(positionSeconds, durationSeconds);
  return (
    <View>
      <View className="flex-row items-center gap-1">
        {/* The whole line resumes it, apart from a button that Dismisses it. */}
        <ResumeButton
          medium={medium}
          label={isOffer ? offerText(title, parked) : resumeText(title)}
          accessibilityValue={{ text: spokenLine(line, spoken) }}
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
        {!isOffer && <DismissButton medium={medium} title={title} />}
      </View>
      <LineShape {...line} />
    </View>
  );
}

function DismissButton({ medium, title }: { readonly medium: Medium; readonly title: string }) {
  const run = useCommand();
  const core = useCore();
  async function dismiss() {
    if (!core) return;
    const result = await run(core.commands.player.dismiss(medium));
    if (Result.isSuccess(result) && result.success)
      AccessibilityInfo.announceForAccessibility(dismissedText(title));
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dismissText(title)}
      className="size-12 items-center justify-center rounded-full active:bg-secondary"
      onPress={() => void dismiss()}
    >
      <Icon name="x" />
    </Pressable>
  );
}

/** What a screen reader says after the name of a line that is one button. */
const spokenLine = (line: ListeningLine, spoken: string, offer?: Offer) =>
  [line.by, offer && offerReason(offer), chapterOf(line), spoken].filter(Boolean).join(", ");

function chapterOf({ chapters, chapter }: ListeningLine) {
  const current = chapters[chapter];
  return current && chapterText(current.title, chapter + 1);
}

function LineText({
  line,
  offer,
  titleClassName,
  spoken,
}: {
  readonly line: ListeningLine;
  readonly offer?: Offer;
  readonly titleClassName: string;
  /** What a screen reader says for the Place. */
  readonly spoken: string;
}) {
  const { title, by, positionSeconds, durationSeconds } = line;
  const chapter = chapterOf(line);
  const reason = offer && offerReason(offer);
  return (
    <View>
      <Name accessibilityRole="header" className={`text-foreground ${titleClassName}`}>
        {title}
      </Name>
      {by !== "" && <Name className="text-body text-muted-foreground">{by}</Name>}
      {reason !== undefined && <Text className="text-caption text-muted-foreground">{reason}</Text>}
      {chapter !== undefined && (
        <Name className="text-caption text-muted-foreground">{chapter}</Name>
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
