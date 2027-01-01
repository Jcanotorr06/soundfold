import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";

import { Page } from "../shell/page.tsx";

const linkClassName = "flex min-h-12 w-fit items-center text-link underline underline-offset-4";
const version = import.meta.env.SOUNDFOLD_VERSION;

export function AboutPage() {
  const { t } = useLingui();
  return (
    <Page name={t`About`}>
      <p className="mt-4 text-title text-muted-foreground">
        <Trans>Version {version}</Trans>
      </p>
      <div className="mt-section space-y-3 text-body">
        <p>
          <Trans>Soundfold is licensed under GPL-3.0-or-later.</Trans>
        </p>
        <p>
          <Trans>
            The App Store exception allows distribution through the Apple App Store if the other GPL
            terms are met. It excludes files borrowed under a copyleft licence.
          </Trans>
        </p>
      </div>
      <div className="mt-4">
        <a href="https://github.com/Jcanotorr06/soundfold" className={linkClassName}>
          <Trans>View source code</Trans>
        </a>
        <a href={`${import.meta.env.BASE_URL}licences/soundfold.txt`} className={linkClassName}>
          <Trans>Soundfold licence and exception</Trans>
        </a>
        <a href={`${import.meta.env.BASE_URL}licences/third-party.txt`} className={linkClassName}>
          <Trans>Third-party licences</Trans>
        </a>
      </div>
      <Link to="/settings" className={`mt-section ${linkClassName}`}>
        <Trans>Back to Settings</Trans>
      </Link>
    </Page>
  );
}
