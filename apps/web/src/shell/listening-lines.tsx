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
import { Link } from "@tanstack/react-router";
import * as Result from "effect/Result";
import { createContext, useContext, useLayoutEffect, useRef } from "react";

import { Icon } from "#components/icon.tsx";
import { Button } from "#components/ui/button.tsx";

import { LibraryCover } from "../library/library-cover.tsx";
import { ResumeButton, useParked } from "../player/parked-covers.tsx";
import { PlayedShape } from "../player/played-shape.tsx";
import { useCore, useListening } from "../player/use-player.ts";
import { useCommand } from "../use-command.ts";
import { announce } from "./announcer.tsx";
import { useKeptFocus } from "./page.tsx";

/** Tells the frame whether the lines are in view, because a narrow window then has no collapsed player. */
export const LinesInViewContext = createContext<(areInView: boolean) => void>(() => {});

const columnsClassNames = ["", "md:grid-cols-[1.6fr_1fr]", "md:grid-cols-[1.6fr_1fr_1fr]"];

/** The three lines of Home: what is current, the biggest, and what is Parked. */
export function ListeningLines() {
  const tellInView = useContext(LinesInViewContext);
  const list = useRef<HTMLUListElement>(null);
  const item = useListening(currentItem);
  const parked = useParked();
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
    <ul
      ref={list}
      className={`grid items-start gap-x-10 gap-y-8 ${item ? (columnsClassNames[parked.length] ?? "") : "md:grid-cols-2"}`}
    >
      {item && <CurrentLine item={item} />}
      {parked.map((one) => (
        <ParkedLine key={one.medium} line={parkedLine(one)} />
      ))}
    </ul>
  );
}

function CurrentLine({ item }: { readonly item: Parameters<typeof listeningLine>[0] }) {
  const { t } = useLingui();
  const run = useCommand();
  const core = useCore();
  const positionSeconds = useListening(({ player }) => player.positionSeconds) ?? 0;
  const isMoving = useListening(({ player }) => player.status === "playing") ?? false;
  const playing = useListening(isPlaying) ?? false;
  if (!core) return null;
  const { play, pause } = core.commands.player;
  const line = listeningLine(item, positionSeconds);
  return (
    <li className="min-w-0">
      {/* With large text, what is beside a cover goes below it. */}
      <div className="flex flex-wrap gap-4 md:flex-col md:flex-nowrap">
        <Link
          to="/player"
          aria-label={t`Open the player`}
          className="w-32 max-w-full shrink-0 self-start rounded-xs focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:w-full md:max-w-[min(26rem,45dvh)]"
        >
          <LibraryCover coverId={line.coverId} library={coversOf(line.medium)} />
        </Link>
        <div className="flex min-w-0 grow basis-32 flex-col items-start gap-3 md:basis-auto md:flex-row md:items-end">
          <LineText line={line} titleClassName="text-2xl md:text-heading" />
          <Button
            size="icon-lg"
            aria-label={playing ? t`Pause` : resumeText(line.title)}
            onClick={() => void run(playing ? pause : play)}
          >
            <Icon name={playing ? "pauseFill" : "playFill"} />
          </Button>
        </div>
      </div>
      <div className="mt-4">
        <PlayedShape {...line} playing={isMoving} />
      </div>
    </li>
  );
}

function ParkedLine({ line }: { readonly line: ListeningLine }) {
  const run = useCommand();
  const core = useCore();
  const dismissButton = useKeptFocus<HTMLButtonElement>();
  const { medium, title, coverId } = line;
  return (
    <li className="relative min-w-0">
      <div className="flex flex-wrap items-center gap-4 md:flex-col md:flex-nowrap md:items-stretch">
        {/* The whole line resumes it, apart from the button that Dismisses it. */}
        <ResumeButton
          medium={medium}
          title={title}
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
            <Button
              ref={dismissButton}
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
          </div>
        </div>
      </div>
      <div className="mt-2">
        <PlayedShape {...line} />
      </div>
    </li>
  );
}

function LineText({
  line: { title, by, chapters, chapter, positionSeconds, durationSeconds },
  className = "",
  titleClassName,
}: {
  readonly line: ListeningLine;
  readonly className?: string;
  readonly titleClassName: string;
}) {
  const current = chapters[chapter];
  return (
    <div className={`min-w-0 grow ${className}`}>
      <h2 className={titleClassName}>{title}</h2>
      {by !== "" && <p className="text-body text-muted-foreground">{by}</p>}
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
