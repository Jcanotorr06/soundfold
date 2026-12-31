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
import { Link } from "@tanstack/react-router";
import * as Result from "effect/Result";
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { LibraryCover } from "../library/library-cover.tsx";
import { useEndedText, useOffers } from "../player/offers.tsx";
import { ResumeButton, useParked } from "../player/parked-covers.tsx";
import { PlayedShape } from "../player/played-shape.tsx";
import { PlayPauseIcon } from "../player/play-pause-icon.tsx";
import { useCore, useListening, useStatusText } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { announce } from "./announcer.tsx";
import { useKeptFocus } from "./page.tsx";

/** Tells the frame whether the lines are in view, because a narrow window then has no collapsed player. */
export const LinesInViewContext = createContext<(areInView: boolean) => void>(() => {});

const columnsClassNames = ["", "md:grid-cols-[1.6fr_1fr]", "md:grid-cols-[1.6fr_1fr_1fr]"];

/**
 * The three lines of Home: what is current, the biggest, and what is Parked. Once what is current has ended,
 * what to carry on with takes its place.
 */
export function ListeningLines() {
  const tellInView = useContext(LinesInViewContext);
  const list = useRef<HTMLUListElement>(null);
  const item = useListening(currentItem);
  const parked = useParked();
  const offers = useOffers();
  const ended = useEndedText();
  const hasOffers = offers.length > 0;
  const [first, ...others] = offers;
  const small = hasOffers ? others : parked;
  // Before the first paint, so that the collapsed player doesn't flash.
  useLayoutEffect(() => {
    if (!list.current) return undefined;
    tellInView(true);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) tellInView(entry.isIntersecting);
    });
    observer.observe(list.current);
    return () => {
      observer.disconnect();
      tellInView(false);
    };
  }, [tellInView]);
  return (
    <>
      {hasOffers && <p className="mb-6 text-title">{ended}</p>}
      <ul
        ref={list}
        className={`grid items-start gap-x-10 gap-y-8 ${item ? (columnsClassNames[small.length] ?? "") : "md:grid-cols-2"}`}
      >
        {first ? <FirstOffer offer={first} /> : item && <CurrentLine item={item} />}
        {small.map((one) => (
          // What was Parked keeps its line when it is offered.
          <SmallLine key={one.medium} parked={one} isOffer={hasOffers} />
        ))}
      </ul>
    </>
  );
}

function CurrentLine({ item }: { readonly item: Parameters<typeof listeningLine>[0] }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const positionSeconds = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const playing = useListening(willPause) ?? false;
  const failed = useListening(hasFailed) ?? false;
  const status = useStatusText();
  const isChecking = useListening((state) => state.isChecking);
  if (!core) return null;
  const { play, pause } = core.commands.player;
  const about = listeningLine(item, positionSeconds);
  const line = { ...about, by: status ?? about.by };
  return (
    <BigLine
      line={line}
      playing={isMoving}
      cover={
        <Link to="/player" aria-label={t`Open the player`} className={bigCoverClassName}>
          <LibraryCover coverId={line.coverId} library={coversOf(line.medium)} />
        </Link>
      }
      button={
        <Button
          size="icon-lg"
          aria-label={playing ? t`Pause` : failed ? t`Try again` : resumeText(line.title)}
          aria-busy={isChecking}
          onClick={() => void run(playing ? pause : play)}
        >
          <PlayPauseIcon />
        </Button>
      }
    />
  );
}

function FirstOffer({ offer }: { readonly offer: Offer }) {
  const line = parkedLine(offer);
  const { medium, title } = line;
  return (
    <BigLine
      line={line}
      offer={offer}
      cover={
        // The whole line goes on with it.
        <ResumeButton
          medium={medium}
          label={offerText(title, offer)}
          className={`after:absolute after:inset-0 ${bigCoverClassName}`}
        >
          <LibraryCover coverId={line.coverId} library={coversOf(medium)} />
        </ResumeButton>
      }
      button={
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Icon name="playFill" className="size-6" />
        </span>
      }
    />
  );
}

const bigCoverClassName =
  "w-32 max-w-full shrink-0 self-start rounded-xs focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:w-full md:max-w-[min(26rem,45dvh)]";

function BigLine({
  line,
  offer,
  playing = false,
  cover,
  button,
}: {
  readonly line: ListeningLine;
  readonly offer?: Offer;
  readonly playing?: boolean;
  /** With what a tap on it does. */
  readonly cover: ReactNode;
  readonly button: ReactNode;
}) {
  const part = useKeptFocus<HTMLLIElement>();
  return (
    <li ref={part} className="relative min-w-0">
      {/* With large text, what is beside a cover goes below it. */}
      <div className="flex flex-wrap gap-4 md:flex-col md:flex-nowrap">
        {cover}
        <div className="flex min-w-0 grow basis-32 flex-col items-start gap-3 md:basis-auto md:flex-row md:items-end">
          <LineText line={line} offer={offer} titleClassName="text-2xl md:text-heading" />
          {button}
        </div>
      </div>
      <div className="mt-4">
        <PlayedShape {...line} playing={playing} />
      </div>
    </li>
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
  const { medium, title, coverId } = line;
  return (
    <li className="relative min-w-0">
      <div className="flex flex-wrap items-center gap-4 md:flex-col md:flex-nowrap md:items-stretch">
        {/* The whole line resumes it, apart from a button that Dismisses it. */}
        <ResumeButton
          medium={medium}
          label={isOffer ? offerText(title, parked) : resumeText(title)}
          className="w-18 after:absolute after:inset-0 md:w-full md:max-w-[min(16rem,28dvh)]"
        >
          <LibraryCover coverId={coverId} library={coversOf(medium)} />
        </ResumeButton>
        <div className="flex min-w-0 grow basis-44 flex-wrap items-center gap-x-1 gap-y-2 md:basis-auto">
          <LineText line={line} className="basis-20 md:basis-32" titleClassName="text-title" />
          <div className="flex shrink-0 gap-1">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary">
              <Icon name="playFill" className="size-5" />
            </span>
            {!isOffer && <DismissButton medium={medium} title={title} />}
          </div>
        </div>
      </div>
      <div className="mt-2">
        <PlayedShape {...line} />
      </div>
    </li>
  );
}

function DismissButton({ medium, title }: { readonly medium: Medium; readonly title: string }) {
  const run = useCommand();
  const core = useCore();
  const button = useKeptFocus<HTMLButtonElement>();
  return (
    <Button
      ref={button}
      variant="ghost"
      size="icon"
      className="relative"
      aria-label={dismissText(title)}
      onClick={() => {
        if (!core) return;
        void run(core.commands.player.dismiss(medium)).then((result) => {
          if (Result.isSuccess(result) && result.success) announce(dismissedText(title));
        });
      }}
    >
      <Icon name="x" />
    </Button>
  );
}

function LineText({
  offer,
  line: { title, by, chapters, chapter, positionSeconds, durationSeconds },
  className = "",
  titleClassName,
}: {
  readonly line: ListeningLine;
  readonly offer?: Offer | undefined;
  readonly className?: string;
  readonly titleClassName: string;
}) {
  const current = chapters[chapter];
  const reason = offer && offerReason(offer);
  return (
    <div className={`min-w-0 grow ${className}`}>
      <h2 className={titleClassName}>{title}</h2>
      {by !== "" && <p className="text-body text-muted-foreground">{by}</p>}
      {reason !== undefined && <p className="text-caption text-muted-foreground">{reason}</p>}
      {current && (
        <p className="text-caption text-muted-foreground">
          {chapterText(current.title, chapter + 1)}
        </p>
      )}
      <p className="text-caption text-muted-foreground tabular-nums">
        <span aria-hidden>{positionText(positionSeconds, durationSeconds)}</span>
        <span className="sr-only">{spokenPosition(positionSeconds, durationSeconds)}</span>
      </p>
    </div>
  );
}
