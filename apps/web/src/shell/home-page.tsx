import { useLingui } from "@lingui/react/macro";
import { connectedMediums, hasLines } from "@soundfold/core";
import { mediumHeading } from "@soundfold/text";
import { Link } from "@tanstack/react-router";

import { Icon } from "#components/icon.tsx";
import { buttonVariants } from "#components/ui/button.tsx";

import { useListening } from "../player/use-player.ts";
import { RefreshButton } from "../sources/refresh-button.tsx";
import { SourceLibraryStatus } from "../sources/source-library-status.tsx";
import { useSource } from "../sources/use-source.ts";
import { HomeSections } from "./home-sections.tsx";
import { ListeningLines } from "./listening-lines.tsx";
import { Page } from "./page.tsx";

export function HomePage() {
  const { t } = useLingui();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  const isListening = useListening(hasLines) ?? false;
  const isLooking = useListening((state) => state.isLooking) ?? true;
  // Neither for a moment at the start, so that a welcome doesn't flash.
  const isWelcome = !isListening && !isLooking;
  // The same page either way, so that its heading keeps focus when the last line goes.
  return (
    <Page
      name={t`Home`}
      wide
      isHeadingSeen={isWelcome}
      action={
        // The bottom bar has no room for it. In a wide window it is in the navigation.
        <Link
          to="/settings"
          aria-label={t`Settings`}
          className={buttonVariants({
            variant: "ghost",
            size: "icon",
            className: "absolute end-3 top-2.5 md:hidden",
          })}
        >
          <Icon name="gearSix" className="size-6" />
        </Link>
      }
      {...(isWelcome && {
        heading: t`Welcome to Soundfold`,
        intro: t`One place to listen to everything on your own servers.`,
      })}
    >
      {isListening && <ListeningLines />}
      {isWelcome && (
        <ul className="mt-section flex flex-wrap gap-x-8 gap-y-2 text-2xl">
          {connectedMediums(music.state, spoken.state).map((medium) => (
            <li key={medium}>{mediumHeading(medium)}</li>
          ))}
        </ul>
      )}
      <SourceLibraryStatus kind="music" onHome />
      <SourceLibraryStatus kind="books-and-shows" onHome />
      {(isListening || isWelcome) && <HomeSections />}
      {(isListening || isWelcome) && (
        <div className="mt-section">
          <RefreshButton />
        </div>
      )}
    </Page>
  );
}
