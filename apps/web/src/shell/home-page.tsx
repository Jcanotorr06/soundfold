import { Trans } from "@lingui/react/macro";
import { mediumHeading } from "@soundfold/text";

export function HomePage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-5xl text-balance">
        <Trans>Welcome to Soundfold</Trans>
      </h1>
      <p className="mt-4 text-lg text-muted-foreground">
        <Trans>One place to listen to everything on your own servers.</Trans>
      </p>
      <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-2 text-2xl">
        <li>{mediumHeading("music")}</li>
        <li>{mediumHeading("audiobook")}</li>
        <li>{mediumHeading("podcast")}</li>
      </ul>
    </main>
  );
}
