import { useLingui } from "@lingui/react/macro";
import { playedShare } from "@soundfold/core";
import { namesText } from "@soundfold/text";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Lit } from "../cover-light/cover-light.tsx";
import { LibraryCover } from "../library/library-cover.tsx";
import type { LibraryKind } from "../library/use-library.ts";
import { BookmarkButton } from "./bookmark-editor.tsx";
import { useKeptFocus } from "../shell/page.tsx";
import { OffersInBar, useOffers } from "./offers.tsx";
import { ParkedCovers, useParked } from "./parked-covers.tsx";
import { PlayerControls } from "./player-controls.tsx";
import { ProgressLine } from "./progress-line.tsx";
import { CurrentSpeed } from "./speed-select.tsx";
import { useLargerText } from "./use-larger-text.ts";
import {
  useChapterName,
  useCurrentBook,
  useCurrentEpisode,
  useCurrentTrack,
  useListening,
  useStatusText,
} from "./use-player.ts";
import { Volume } from "./volume.tsx";

/**
 * What is played, on every page but the player's own: a card above the navigation of a narrow window, or
 * a bar as wide as the window with every control. It is there once there is a Queue, a Book or an Episode.
 * When that has ended, what to carry on with takes its place.
 */
export function BottomBar(props: {
  readonly listButton: ReactNode;
  /** While Home shows the same, a narrow window has no card. */
  readonly areLinesInView: boolean;
}) {
  return (
    <div className={props.areLinesInView ? "max-md:hidden" : ""}>
      <CurrentBar {...props} />
    </div>
  );
}

const barClassName =
  "pointer-events-auto max-md:mx-3 max-md:mb-2 max-md:overflow-hidden max-md:rounded-2xl max-md:border max-md:shadow-lg md:border-t";

function CurrentBar({ listButton }: { readonly listButton: ReactNode }) {
  const track = useCurrentTrack();
  const book = useCurrentBook();
  const episode = useCurrentEpisode();
  const chapter = useChapterName();
  if (useOffers().length > 0)
    return (
      <Lit className={barClassName}>
        <OffersInBar />
      </Lit>
    );
  if (track) {
    const { title, artist, coverId } = track;
    return <Bar title={title} secondLine={artist} coverId={coverId} buttons={listButton} />;
  }
  const buttons = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <CurrentSpeed />
      {book && <BookmarkButton key={book.id} book={book} />}
      {listButton}
    </div>
  );
  if (book)
    return (
      <Bar
        title={book.title}
        secondLine={chapter ?? namesText(book.authors)}
        coverId={book.coverId}
        library="books"
        buttons={buttons}
      />
    );
  if (!episode) return null;
  return (
    <Bar
      title={episode.title}
      secondLine={episode.show.title}
      coverId={episode.show.coverId}
      library="shows"
      buttons={buttons}
    />
  );
}

/**
 * How the bar of a wide window is divided. A Book and an Episode have more buttons, and Parked covers take
 * room too. Until the window is wide enough for them all, the bar has two rows, with the covers in the first.
 */
const layouts = {
  music: {
    alone: {
      columnsClassName: "md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_9rem_auto]",
      whoClassName: "",
      secondRowClassName: "",
      buttonsClassName: "",
    },
    withParked: {
      columnsClassName:
        "md:max-lg:grid-cols-[minmax(0,1fr)_9rem_auto_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_9rem_auto_auto]",
      whoClassName: "md:max-lg:col-span-2",
      secondRowClassName: "md:max-lg:order-1",
      buttonsClassName: "md:max-lg:col-span-2 md:max-lg:justify-self-end",
    },
  },
  spoken: {
    alone: {
      columnsClassName:
        "md:max-lg:grid-cols-[minmax(0,1fr)_9rem_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_9rem_auto]",
      whoClassName: "md:max-lg:col-span-2",
      secondRowClassName: "",
      buttonsClassName: "",
    },
    withParked: {
      columnsClassName:
        "md:max-xl:grid-cols-[minmax(0,1fr)_9rem_auto_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_9rem_auto_auto]",
      whoClassName: "md:max-xl:col-span-2",
      secondRowClassName: "md:max-xl:order-1",
      buttonsClassName: "md:max-xl:col-span-2 md:max-xl:justify-self-end",
    },
  },
};

function Bar({
  title,
  secondLine,
  coverId,
  library,
  buttons,
}: {
  readonly title: string;
  readonly secondLine: string;
  readonly coverId: string | undefined;
  readonly library?: LibraryKind;
  /** What a narrow window has in the open player, such as what opens the Queue beside the page. */
  readonly buttons: ReactNode;
}) {
  const { t } = useLingui();
  const [cover, isTextLarger] = useLargerText<HTMLAnchorElement>();
  const section = useKeptFocus<HTMLElement>();
  const hasParked = useParked().length > 0;
  const status = useStatusText();
  const { columnsClassName, whoClassName, secondRowClassName, buttonsClassName } =
    layouts[library === undefined ? "music" : "spoken"][hasParked ? "withParked" : "alone"];
  const line = isTextLarger ? "" : "max-md:truncate";
  return (
    // The border and the padding of the card are 8 pixels together.
    <Lit className={barClassName}>
      <section
        ref={section}
        aria-label={t`Player`}
        className={`flex flex-wrap items-center justify-end gap-x-2 p-1.75 md:grid md:gap-x-6 md:px-gutter md:py-2 ${columnsClassName}`}
      >
        <div className={`relative flex min-w-0 grow basis-32 items-center gap-3 ${whoClassName}`}>
          <Link
            ref={cover}
            to="/player"
            // Always the same, so that a screen reader doesn't announce the next Track.
            aria-label={t`Open the player`}
            className="w-12 shrink-0 rounded-xs after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <LibraryCover coverId={coverId} library={library} />
          </Link>
          <div className="min-w-0 wrap-anywhere">
            <p className={`text-caption font-bold ${line}`}>{title}</p>
            <p className={`text-caption text-muted-foreground ${line}`}>{status ?? secondLine}</p>
          </div>
        </div>
        <PlayerControls collapsed />
        <div className={`max-md:hidden ${secondRowClassName}`}>
          <ProgressLine />
        </div>
        <div className={`max-md:hidden ${secondRowClassName}`}>
          <Volume />
        </div>
        <div className={`max-md:hidden ${secondRowClassName} ${buttonsClassName}`}>{buttons}</div>
        {hasParked && (
          <div className="flex items-center justify-end gap-1 md:gap-2">
            <ParkedCovers />
          </div>
        )}
      </section>
      <ThinLine />
    </Lit>
  );
}

/** How far the Track, the Book or the Episode is, along the edge of the card. Seeking is in the open player. */
function ThinLine() {
  const share = useListening(playedShare) ?? 0;
  return (
    <div
      aria-hidden
      data-slot="thin-line"
      style={{ "--played": `${share * 100}%` }}
      className="pointer-events-none absolute inset-x-0 bottom-0 h-0.75 bg-border md:hidden"
    >
      {/* A border, because a Windows contrast theme gives every background the same color. */}
      <div className="w-(--played) border-b-3 border-primary" />
    </div>
  );
}
