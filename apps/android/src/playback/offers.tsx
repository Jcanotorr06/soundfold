import { useLingui } from "@lingui/react/macro";
import { coversOf, type Offer, parkedLine } from "@soundfold/core";
import { endedText, offerReason, offerText, positionText, spokenPosition } from "@soundfold/text";
import { useRouter } from "expo-router";
import { Pressable, useWindowDimensions, View } from "react-native";

import { Text } from "../components/text.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import { ResumeButton } from "./parked-covers.tsx";
import { useListening } from "./use-player.ts";

const nothing: ReadonlyArray<Offer> = [];

export const useOffers = () => useListening(({ offers }) => offers) ?? nothing;

/** Says what has ended, for beside what is offered in its place. */
export const useEndedText = () =>
  useListening(({ book, episode }) => endedText((book ?? episode)?.title)) ?? "";

/** What the player shows once something has ended: a cover for each thing to carry on with. */
export function OffersInPlayer() {
  const { t } = useLingui();
  const ended = useEndedText();
  const { fontScale } = useWindowDimensions();
  return (
    <>
      <Text accessibilityRole="header" className="mt-section text-display text-foreground">
        {ended}
      </Text>
      <Text className="mt-2 text-title text-muted-foreground">{t`Carry on with`}</Text>
      <View className="mt-8 flex-row flex-wrap justify-between gap-y-8">
        {useOffers().map((offer) => (
          // With large text, two beside each other have no room for their titles.
          <OfferTile
            key={offer.medium}
            offer={offer}
            className={fontScale > 1.5 ? "w-full" : "w-[47%]"}
          />
        ))}
      </View>
    </>
  );
}

function OfferTile({ offer, className }: { readonly offer: Offer; readonly className: string }) {
  const { medium, title, coverId, positionSeconds, durationSeconds } = parkedLine(offer);
  const reason = offerReason(offer);
  return (
    <ResumeButton
      medium={medium}
      label={offerText(title, offer)}
      accessibilityValue={{ text: reason ?? spokenPosition(positionSeconds, durationSeconds) }}
      className={className}
    >
      <LibraryCover coverId={coverId} library={coversOf(medium)} />
      <Text className="mt-3 text-title text-foreground">{title}</Text>
      <Text className="text-caption text-muted-foreground tabular-nums">
        {reason ?? positionText(positionSeconds, durationSeconds)}
      </Text>
    </ResumeButton>
  );
}

/** The same in the collapsed player, which has room for the covers only. */
export function OffersInBar() {
  const { t } = useLingui();
  const router = useRouter();
  const ended = useEndedText();
  const { fontScale } = useWindowDimensions();
  // At larger text sizes both wrap, and the card grows.
  const lines = fontScale > 1 ? {} : { numberOfLines: 1 };
  return (
    <View className="flex-row flex-wrap items-center justify-end p-1.75">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Open the player`}
        accessibilityValue={{ text: [ended, t`Carry on with`].join(", ") }}
        className="min-h-12 min-w-40 flex-1 justify-center ps-1 active:opacity-80"
        onPress={() => router.push("/player")}
      >
        <Text {...lines} className="text-caption font-bold text-foreground">
          {ended}
        </Text>
        <Text {...lines} className="text-caption text-muted-foreground">
          {t`Carry on with`}
        </Text>
      </Pressable>
      {useOffers().map((offer) => {
        const { medium, title, coverId } = parkedLine(offer);
        return (
          <ResumeButton
            key={medium}
            medium={medium}
            label={offerText(title, offer)}
            className="size-12 items-center justify-center"
          >
            <View className="w-10">
              <LibraryCover coverId={coverId} library={coversOf(medium)} />
            </View>
          </ResumeButton>
        );
      })}
    </View>
  );
}
