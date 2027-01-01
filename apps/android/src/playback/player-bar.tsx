import { useLingui } from "@lingui/react/macro";
import { playedShare } from "@soundfold/core";
import { namesText } from "@soundfold/text";
import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { Name } from "../components/text.tsx";
import { Lit } from "../cover-light/cover-light.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { OffersInBar, useOffers } from "./offers.tsx";
import { ParkedCovers } from "./parked-covers.tsx";
import { PlayerControls } from "./player-controls.tsx";
import {
  useChapterName,
  useCurrentBook,
  useCurrentEpisode,
  useCurrentTrack,
  useListening,
  useStatusText,
} from "./use-player.ts";

/**
 * What is played, as a card above the navigation. It is there once there is a Queue, a Book or an Episode.
 * When that has ended, what to carry on with takes its place.
 */
export function PlayerBar() {
  if (useOffers().length === 0) return <CurrentBar />;
  return (
    <Lit className={barClassName}>
      <OffersInBar />
    </Lit>
  );
}

// The border and the padding are 8 dp together.
const barClassName = "mx-3 mb-2 overflow-hidden rounded-2xl border border-border shadow-lg";

function CurrentBar() {
  const { t } = useLingui();
  const router = useRouter();
  const track = useCurrentTrack();
  const book = useCurrentBook();
  const episode = useCurrentEpisode();
  const chapter = useChapterName();
  const status = useStatusText();
  const title = (book ?? episode ?? track)?.title;
  if (title === undefined) return null;
  const secondLine =
    status ??
    (book ? (chapter ?? namesText(book.authors)) : (episode?.show.title ?? track?.artist));
  const coverId = (book ?? episode?.show ?? track)?.coverId;
  const open = () => router.push("/player");
  return (
    <Lit className={barClassName}>
      <View className="flex-row flex-wrap items-center justify-end p-1.75">
        <View className="min-w-40 flex-1 flex-row items-center gap-3">
          <Pressable
            accessibilityRole="button"
            // Always the same, so that a screen reader doesn't announce the next Track.
            accessibilityLabel={t`Open the player`}
            className="size-12 active:opacity-80"
            onPress={open}
          >
            <LibraryCover coverId={coverId} library={track ? "music" : "books"} />
          </Pressable>
          <Pressable
            accessibilityLabel={[title, secondLine].filter(Boolean).join(", ")}
            className="min-h-12 shrink grow justify-center active:opacity-80"
            onPress={open}
          >
            {/* At larger text sizes both wrap, and the card grows. */}
            <Name className="text-caption font-bold text-foreground">{title}</Name>
            <Name className="text-caption text-muted-foreground">{secondLine}</Name>
          </Pressable>
        </View>
        <PlayerControls collapsed />
        <ParkedCovers />
      </View>
      <ThinLine />
    </Lit>
  );
}

/** How far the Track, the Book or the Episode is, along the edge of the card. Seeking is in the open player. */
function ThinLine() {
  const share = useListening(playedShare) ?? 0;
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="absolute inset-x-0 bottom-0 h-0.75 bg-border"
    >
      <View className="h-full bg-primary" style={{ width: `${share * 100}%` }} />
    </View>
  );
}
