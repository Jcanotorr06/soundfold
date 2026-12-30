import { Trans, useLingui } from "@lingui/react/macro";
import { coversOf, type Offer, parkedLine } from "@soundfold/core";
import { endedText, offerReason, offerText, positionText, spokenPosition } from "@soundfold/text";
import { Link } from "@tanstack/react-router";

import { LibraryCover } from "../library/library-cover.tsx";
import { useKeptFocus } from "../shell/page.tsx";
import { ResumeButton } from "./parked-covers.tsx";
import { useLargerText } from "./use-larger-text.ts";
import { useListening } from "./use-player.ts";

const nothing: ReadonlyArray<Offer> = [];

export const useOffers = () => useListening(({ offers }) => offers) ?? nothing;

/** Says what has ended, for beside what is offered in its place. */
export const useEndedText = () =>
  useListening(({ book, episode }) => endedText((book ?? episode)?.title)) ?? "";

/** What the player shows once something has ended: a cover for each thing to carry on with. */
export function OffersInPlayer() {
  const ended = useEndedText();
  return (
    <>
      <p className="mt-section text-display text-balance">{ended}</p>
      <p className="mt-2 text-title text-muted-foreground">
        <Trans>Carry on with</Trans>
      </p>
      <ul className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-x-6 gap-y-8">
        {useOffers().map((offer) => (
          <li key={offer.medium} className="relative min-w-0">
            <OfferButton offer={offer} className="w-full" />
            <OfferWords offer={offer} className="mt-3" titleClassName="text-title" />
          </li>
        ))}
      </ul>
    </>
  );
}

/** The same in the bottom bar. A narrow window has room for the covers only. */
export function OffersInBar() {
  const { t } = useLingui();
  const ended = useEndedText();
  const [text, isTextLarger] = useLargerText<HTMLDivElement>();
  const section = useKeptFocus<HTMLElement>();
  const line = isTextLarger ? "" : "max-md:truncate";
  return (
    <section
      ref={section}
      aria-label={t`Player`}
      className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 p-1.75 md:flex-nowrap md:gap-x-8 md:px-gutter md:py-2"
    >
      <div
        ref={text}
        className="relative flex min-h-12 min-w-0 grow basis-32 flex-col justify-center ps-1 wrap-anywhere md:max-w-72 md:grow-0 md:basis-1/4"
      >
        <p className={`text-caption font-bold ${line}`}>{ended}</p>
        <p className={`text-caption text-muted-foreground ${line}`}>
          <Trans>Carry on with</Trans>
        </p>
        <Link
          to="/player"
          aria-label={t`Open the player`}
          className="absolute inset-0 rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
      </div>
      <ul className="flex items-center gap-1 md:min-w-0 md:flex-1 md:gap-6">
        {useOffers().map((offer) => (
          <li
            key={offer.medium}
            className="relative flex min-w-0 items-center gap-3 md:max-w-80 md:flex-1"
          >
            <OfferButton
              offer={offer}
              className="flex size-11 items-center justify-center md:size-12"
              coverClassName="w-10 md:w-12"
            />
            <OfferWords
              offer={offer}
              className="max-md:hidden"
              titleClassName="text-caption font-bold"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The cover, which goes on with it, as does the rest of what it is in. */
function OfferButton({
  offer,
  className,
  coverClassName = "",
}: {
  readonly offer: Offer;
  readonly className: string;
  readonly coverClassName?: string;
}) {
  const { medium, title, coverId } = parkedLine(offer);
  return (
    <ResumeButton
      medium={medium}
      label={offerText(title, offer)}
      className={`after:absolute after:inset-0 ${className}`}
    >
      <span className={coverClassName}>
        <LibraryCover coverId={coverId} library={coversOf(medium)} />
      </span>
    </ResumeButton>
  );
}

/** What it is, and why it is offered. For what was Parked, that is where it goes on. */
function OfferWords({
  offer,
  className,
  titleClassName,
}: {
  readonly offer: Offer;
  readonly className: string;
  readonly titleClassName: string;
}) {
  const { title, positionSeconds, durationSeconds } = parkedLine(offer);
  const reason = offerReason(offer);
  return (
    <div className={`min-w-0 wrap-anywhere ${className}`}>
      <p className={titleClassName}>{title}</p>
      <p className="text-caption text-muted-foreground tabular-nums">
        {reason ?? (
          <>
            <span aria-hidden>{positionText(positionSeconds, durationSeconds)}</span>
            <span className="sr-only">{spokenPosition(positionSeconds, durationSeconds)}</span>
          </>
        )}
      </p>
    </div>
  );
}
