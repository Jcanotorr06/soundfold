import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { buttonVariants } from "#components/ui/button.tsx";

import { Page } from "../shell/page.tsx";
import { LoadingLine } from "./loading-line.tsx";
import { useMusicLibrary } from "./use-music-library.ts";

/** It may still arrive, until the library is whole. */
export function MissingPage({
  name,
  intro,
  isKnown = true,
}: {
  readonly name: string;
  readonly intro: string;
  /** For what arrives beside the library: whether that is there. */
  readonly isKnown?: boolean;
}) {
  const isWhole = useMusicLibrary(({ state }) => state.getState().status === "whole");
  if (!isWhole || !isKnown)
    return (
      <Page name={name}>
        <LoadingLine />
      </Page>
    );
  return (
    <Page name={name} intro={intro}>
      <p className="mt-section">
        <Link to="/library" className={buttonVariants()}>
          <Trans>Go to Library</Trans>
        </Link>
      </p>
    </Page>
  );
}
