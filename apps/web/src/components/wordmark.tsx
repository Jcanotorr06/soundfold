import { Trans } from "@lingui/react/macro";

/** Soundfold's name as a logo. The dot has the color of what has been played. docs/visual-design.md#wordmark */
export function Wordmark() {
  return (
    <p className="font-heading text-2xl leading-tight tracking-[-0.035em] [font-stretch:var(--font-width)]">
      <span aria-hidden>
        {/* oxlint-disable-next-line react/jsx-no-literals -- A logo, which no language translates. */}
        soundfold
        <span className="ms-[0.08em] inline-block size-[0.24em] rounded-full bg-primary" />
      </span>
      <span className="sr-only">
        <Trans>Soundfold</Trans>
      </span>
    </p>
  );
}
