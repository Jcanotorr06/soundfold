import { Trans, useLingui } from "@lingui/react/macro";
import { connectedMediums } from "@soundfold/core";
import { mediumHeading } from "@soundfold/text";
import { Link } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";

import { useSource } from "../sources/use-source.ts";
import { Page } from "./page.tsx";

export function HomePage() {
  const { t } = useLingui();
  const music = useSource("music", (status) => status?.source);
  const spoken = useSource("books-and-shows", (status) => status?.source);
  return (
    <Page
      name={t`Home`}
      heading={t`Welcome to Soundfold`}
      intro={t`One place to listen to everything on your own servers.`}
    >
      <ul className="mt-section flex flex-wrap gap-x-8 gap-y-2 text-2xl">
        {connectedMediums(music.state, spoken.state).map((medium) => (
          <li key={medium}>{mediumHeading(medium)}</li>
        ))}
      </ul>
      {/* The bottom bar has no room for it. In a wide window it is at the top. */}
      <p className="mt-section md:hidden">
        <Link to="/settings" className={buttonVariants({ variant: "secondary" })}>
          <Trans>Settings</Trans>
        </Link>
      </p>
    </Page>
  );
}
